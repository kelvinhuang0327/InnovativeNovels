package com.innovativenovels.app;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Export rules shared with ios/App/App/LocalFileExport.swift. Kept free of Android imports so
 * plain JVM tests can cover them.
 */
final class LocalFileExport {

    static final String EPUB = "application/epub+zip";
    static final int MAX_CONTENT_BYTES = 15 * 1024 * 1024;
    static final int MAX_FILENAME_BYTES = 240;

    /** Refused before anything is shown to the user. */
    static final class RejectedException extends Exception {

        final String code;

        private RejectedException(String message, String code) {
            super(message);
            this.code = code;
        }
    }

    /** The document the user picked. */
    interface Destination {
        /** Opens for writing, discarding any previous content. */
        OutputStream open() throws IOException;

        /** True only when the document is known to hold no content. */
        boolean isEmpty() throws IOException;

        void delete() throws IOException;
    }

    private byte[] pendingContent;

    /** Accepts one text export; see {@link #begin(String, byte[], String)}. */
    void begin(String filename, String content, String mimeType) throws RejectedException {
        begin(filename, content == null ? new byte[0] : content.getBytes(StandardCharsets.UTF_8), mimeType);
    }

    /** Accepts one export and holds its content until {@link #take()}. */
    synchronized void begin(String filename, byte[] content, String mimeType) throws RejectedException {
        if (pendingContent != null) {
            throw new RejectedException("An export is already open.", "EXPORT_BUSY");
        }
        if (
            !isValidFilename(filename) ||
            !isMatchingType(filename, mimeType) ||
            content.length == 0 ||
            content.length > MAX_CONTENT_BYTES
        ) {
            throw new RejectedException("The export file is invalid or exceeds 15 MB.", "INVALID_EXPORT");
        }
        pendingContent = content;
    }

    /** Ends the open export and returns its content, or null when this instance never started one. */
    synchronized byte[] take() {
        byte[] content = pendingContent;
        pendingContent = null;
        return content;
    }

    /** Writes everything or throws, leaving no partial document behind. */
    static void write(Destination destination, byte[] content) throws IOException {
        boolean opened = false;
        // Closing is part of saving: cloud providers report failed uploads there.
        try (OutputStream output = destination.open()) {
            opened = true;
            output.write(content);
        } catch (IOException | RuntimeException error) {
            try {
                if (opened) destination.delete();
                else discardIfEmpty(destination);
            } catch (IOException | RuntimeException cleanupError) {
                error.addSuppressed(cleanupError);
            }
            throw new IOException("The export was not saved.", error);
        }
    }

    /**
     * Removes the empty document the system creates for a new name. The user may instead have picked
     * an earlier export to replace; until we write to it, that file is intact and must be kept.
     */
    static void discardIfEmpty(Destination destination) throws IOException {
        if (destination.isEmpty()) destination.delete();
    }

    private static boolean isValidFilename(String filename) {
        return (
            filename != null &&
            !filename.isEmpty() &&
            !filename.equals(".") &&
            !filename.equals("..") &&
            filename.getBytes(StandardCharsets.UTF_8).length <= MAX_FILENAME_BYTES &&
            filename.chars().noneMatch((character) -> character == '/' || character == '\\' || character < 0x20)
        );
    }

    private static boolean isMatchingType(String filename, String mimeType) {
        return (
            ("application/json".equals(mimeType) && filename.endsWith(".json")) ||
            ("text/plain".equals(mimeType) && filename.endsWith(".txt")) ||
            (EPUB.equals(mimeType) && filename.endsWith(".epub"))
        );
    }
}
