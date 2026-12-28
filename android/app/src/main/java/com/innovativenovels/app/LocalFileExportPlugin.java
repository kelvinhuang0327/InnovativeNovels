package com.innovativenovels.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.widget.Toast;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * App-owned local export: the user picks the location in the system's create-document screen, so no
 * storage permission is needed.
 */
@CapacitorPlugin(name = "LocalFileExport")
public class LocalFileExportPlugin extends Plugin {

    private final LocalFileExport export = new LocalFileExport();

    @PluginMethod
    public void exportFile(PluginCall call) {
        String filename = call.getString("filename");
        String mimeType = call.getString("mimeType");
        try {
            String content = call.getString("content");
            if (LocalFileExport.EPUB.equals(mimeType)) export.begin(filename, decode(content), mimeType);
            else export.begin(filename, content, mimeType);
        } catch (LocalFileExport.RejectedException error) {
            call.reject(error.getMessage(), error.code);
            return;
        }
        // Capacitor puts the call's options in the saved instance state while another screen is open,
        // and Android kills the app when that state exceeds about 1 MB.
        call.getData().remove("content");

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mimeType)
            .putExtra(Intent.EXTRA_TITLE, filename);
        try {
            startActivityForResult(call, intent, "onDestinationChosen");
        } catch (RuntimeException error) {
            // For example, a device without a file manager.
            export.take();
            call.reject("The system file screen cannot be opened.", "EXPORT_UNAVAILABLE", error);
        }
    }

    /** An EPUB arrives as Base64. Anything else becomes empty, which the export rules refuse. */
    private static byte[] decode(String content) {
        try {
            return content == null ? new byte[0] : Base64.decode(content, Base64.DEFAULT);
        } catch (IllegalArgumentException error) {
            return new byte[0];
        }
    }

    @ActivityCallback
    private void onDestinationChosen(PluginCall call, ActivityResult result) {
        Intent data = result.getData();
        Uri uri = result.getResultCode() == Activity.RESULT_OK && data != null ? data.getData() : null;
        // Same background thread as exportFile, so a second export cannot start during the write.
        bridge.execute(() -> complete(call, uri));
    }

    private void complete(PluginCall call, Uri uri) {
        byte[] content = export.take();
        if (content == null) {
            // Android recreated the app while the system screen was open. The content and the waiting
            // page are gone, so say what happened instead of resuming.
            if (uri != null) discardUnwritten(uri);
            showNotice(uri == null ? R.string.export_cancelled : R.string.export_interrupted);
            return;
        }
        if (uri == null) {
            call.resolve(new JSObject().put("status", "cancelled"));
            return;
        }
        try {
            LocalFileExport.write(new Document(uri), content);
        } catch (IOException error) {
            call.reject("The file could not be saved. Original data is retained.", "EXPORT_FAILED", error);
            if (getActivity().isDestroyed()) showNotice(R.string.export_interrupted);
            return;
        }
        String savedName = displayName(uri, call.getString("filename"));
        call.resolve(new JSObject().put("status", "saved").put("filename", savedName).put("location", "user-selected"));
        if (getActivity().isDestroyed()) showNotice(R.string.export_saved, savedName);
    }

    private void discardUnwritten(Uri uri) {
        try {
            LocalFileExport.discardIfEmpty(new Document(uri));
        } catch (IOException | RuntimeException ignored) {
            // Nothing was written; at worst an empty file stays where the user can see it.
        }
    }

    /** Native message for when the page that asked for the export no longer exists. */
    private void showNotice(int message, Object... arguments) {
        Context context = getContext().getApplicationContext();
        bridge.executeOnMainThread(() -> Toast.makeText(context, context.getString(message, arguments), Toast.LENGTH_LONG).show());
    }

    /** The user can rename the file, and the system adds a number to a name already in use. */
    private String displayName(Uri uri, String fallback) {
        String[] columns = { OpenableColumns.DISPLAY_NAME };
        try (Cursor cursor = getContext().getContentResolver().query(uri, columns, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) return cursor.getString(0);
        } catch (RuntimeException ignored) {
            // The file is saved either way.
        }
        return fallback;
    }

    private final class Document implements LocalFileExport.Destination {

        private final ContentResolver resolver = getContext().getContentResolver();
        private final Uri uri;

        Document(Uri uri) {
            this.uri = uri;
        }

        @Override
        public OutputStream open() throws IOException {
            // Plain "w" does not shorten an existing longer file on recent Android versions.
            OutputStream output = resolver.openOutputStream(uri, "wt");
            if (output == null) throw new IOException("The document provider did not open the file.");
            return output;
        }

        @Override
        public boolean isEmpty() throws IOException {
            try (InputStream input = resolver.openInputStream(uri)) {
                return input != null && input.read() == -1;
            }
        }

        @Override
        public void delete() throws IOException {
            if (!DocumentsContract.deleteDocument(resolver, uri)) {
                throw new IOException("The document provider did not delete the file.");
            }
        }
    }
}
