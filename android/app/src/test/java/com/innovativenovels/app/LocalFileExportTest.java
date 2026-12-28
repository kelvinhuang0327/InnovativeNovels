package com.innovativenovels.app;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.junit.Test;

public class LocalFileExportTest {

    private static final byte[] CONTENT = "{\"筆記\":1}".getBytes(StandardCharsets.UTF_8);
    private static final byte[] EARLIER_EXPORT = "earlier export that is longer than the new one".getBytes(StandardCharsets.UTF_8);

    @Test
    public void refusesASecondExportUntilTheFirstEnds() throws Exception {
        LocalFileExport export = new LocalFileExport();
        export.begin("first.json", "1", "application/json");

        LocalFileExport.RejectedException rejection = assertThrows(LocalFileExport.RejectedException.class, () ->
            export.begin("second.json", "2", "application/json")
        );

        assertEquals("EXPORT_BUSY", rejection.code);
        assertArrayEquals(new byte[] { '1' }, export.take());
        export.begin("second.json", "2", "application/json");
        assertArrayEquals(new byte[] { '2' }, export.take());
    }

    @Test
    public void keepsEveryByteOfABinaryExport() throws Exception {
        byte[] everyByte = new byte[256];
        for (int value = 0; value < everyByte.length; value++) everyByte[value] = (byte) value;
        LocalFileExport export = new LocalFileExport();

        export.begin("book.epub", everyByte, LocalFileExport.EPUB);

        assertArrayEquals(everyByte, export.take());
    }

    @Test
    public void aRecreatedInstanceHasNoContentToSave() {
        assertNull(new LocalFileExport().take());
    }

    @Test
    public void writesTheWholeContentOverAnEarlierExport() throws Exception {
        FakeDocument document = new FakeDocument(EARLIER_EXPORT, Failure.NONE);

        LocalFileExport.write(document, CONTENT);

        assertArrayEquals(CONTENT, document.content.toByteArray());
        assertFalse(document.deleted);
    }

    @Test
    public void deletesTheUnfinishedFileWhenTheWriteFails() throws Exception {
        for (Failure failure : new Failure[] { Failure.WRITE, Failure.WRITE_UNCHECKED, Failure.CLOSE }) {
            FakeDocument document = new FakeDocument(new byte[0], failure);

            assertThrows(failure.name(), IOException.class, () -> LocalFileExport.write(document, CONTENT));

            assertTrue(failure.name(), document.deleted);
        }
    }

    @Test
    public void stillReportsTheFailureWhenTheUnfinishedFileCannotBeDeleted() throws Exception {
        FakeDocument document = new FakeDocument(new byte[0], Failure.WRITE);
        document.canDelete = false;

        IOException error = assertThrows(IOException.class, () -> LocalFileExport.write(document, CONTENT));

        assertEquals(1, error.getCause().getSuppressed().length);
    }

    @Test
    public void onlyRemovesAnUnopenedDocumentThatIsEmpty() throws Exception {
        FakeDocument created = new FakeDocument(new byte[0], Failure.OPEN);
        FakeDocument earlier = new FakeDocument(EARLIER_EXPORT, Failure.OPEN);

        assertThrows(IOException.class, () -> LocalFileExport.write(created, CONTENT));
        assertThrows(IOException.class, () -> LocalFileExport.write(earlier, CONTENT));

        assertTrue(created.deleted);
        assertFalse(earlier.deleted);
        assertArrayEquals(EARLIER_EXPORT, earlier.content.toByteArray());
    }

    private enum Failure {
        NONE,
        OPEN,
        WRITE,
        WRITE_UNCHECKED,
        CLOSE
    }

    private static final class FakeDocument implements LocalFileExport.Destination {

        final ByteArrayOutputStream content = new ByteArrayOutputStream();
        private final Failure failure;
        boolean canDelete = true;
        boolean deleted = false;

        FakeDocument(byte[] existing, Failure failure) throws IOException {
            content.write(existing);
            this.failure = failure;
        }

        @Override
        public OutputStream open() throws IOException {
            if (failure == Failure.OPEN) throw new IOException("open");
            content.reset();
            return new OutputStream() {
                @Override
                public void write(int value) throws IOException {
                    if (content.size() == 3) {
                        if (failure == Failure.WRITE) throw new IOException("disk full");
                        if (failure == Failure.WRITE_UNCHECKED) throw new SecurityException("access revoked");
                    }
                    content.write(value);
                }

                @Override
                public void close() throws IOException {
                    if (failure == Failure.CLOSE) throw new IOException("upload failed");
                }
            };
        }

        @Override
        public boolean isEmpty() {
            return content.size() == 0;
        }

        @Override
        public void delete() throws IOException {
            if (!canDelete) throw new IOException("delete");
            deleted = true;
        }
    }
}
