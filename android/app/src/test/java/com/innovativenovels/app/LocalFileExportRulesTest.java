package com.innovativenovels.app;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.junit.runners.Parameterized;
import org.junit.runners.Parameterized.Parameters;

/** Which files are accepted; the same rules as the iOS plugin. */
@RunWith(Parameterized.class)
public class LocalFileExportRulesTest {

    private static final String JSON = "application/json";
    private static final String TEXT = "text/plain";
    private static final String EPUB = "application/epub+zip";
    private static final int LIMIT = 15 * 1024 * 1024;

    @Parameters(name = "{0}")
    public static Iterable<Object[]> cases() {
        return Arrays.asList(
            new Object[][] {
                // name, filename, content, mimeType, accepted
                { "json", "backup.json", "{}", JSON, true },
                { "txt", "notes.txt", "筆記\n第二行", TEXT, true },
                { "Chinese filename", "閱讀備份 2026-12-26.json", "{}", JSON, true },
                { "content of exactly 15 MB", "backup.json", ascii(LIMIT), JSON, true },
                { "content one byte over 15 MB", "backup.json", ascii(LIMIT + 1), JSON, false },
                { "Chinese content of exactly 15 MB in UTF-8", "notes.txt", chinese(LIMIT / 3), TEXT, true },
                { "Chinese content over 15 MB in UTF-8", "notes.txt", chinese(LIMIT / 3 + 1), TEXT, false },
                { "empty content", "backup.json", "", JSON, false },
                { "missing content", "backup.json", null, JSON, false },
                { "filename of 240 bytes", ascii(235) + ".json", "{}", JSON, true },
                { "filename of 241 bytes", ascii(236) + ".json", "{}", JSON, false },
                { "Chinese filename over 240 bytes", chinese(79) + ".json", "{}", JSON, false },
                { "filename with slash", "a/backup.json", "{}", JSON, false },
                { "filename with backslash", "a\\backup.json", "{}", JSON, false },
                { "filename with line break", "a\nbackup.json", "{}", JSON, false },
                { "empty filename", "", "{}", JSON, false },
                { "missing filename", null, "{}", JSON, false },
                { "dot filename", "..", "{}", JSON, false },
                { "json extension with text type", "backup.json", "{}", TEXT, false },
                { "txt extension with json type", "notes.txt", "{}", JSON, false },
                { "epub", "潮汐.epub", "PK", EPUB, true },
                { "epub extension with json type", "book.epub", "{}", JSON, false },
                { "json extension with epub type", "backup.json", "PK", EPUB, false },
                { "empty epub", "book.epub", "", EPUB, false },
                { "unsupported type", "page.html", "<p>", "text/html", false },
                { "missing type", "backup.json", "{}", null, false }
            }
        );
    }

    private final String filename;
    private final String content;
    private final String mimeType;
    private final boolean accepted;

    public LocalFileExportRulesTest(String name, String filename, String content, String mimeType, boolean accepted) {
        this.filename = filename;
        this.content = content;
        this.mimeType = mimeType;
        this.accepted = accepted;
    }

    @Test
    public void appliesTheExportRules() throws Exception {
        LocalFileExport export = new LocalFileExport();

        if (accepted) {
            export.begin(filename, content, mimeType);
            assertArrayEquals(content.getBytes(StandardCharsets.UTF_8), export.take());
            return;
        }

        LocalFileExport.RejectedException rejection = assertThrows(
            LocalFileExport.RejectedException.class,
            () -> export.begin(filename, content, mimeType)
        );
        assertEquals("INVALID_EXPORT", rejection.code);
        assertNull(export.take());
        // A refused file must not block the next export.
        export.begin("backup.json", "{}", JSON);
        assertNotNull(export.take());
    }

    private static String ascii(int length) {
        return "a".repeat(length);
    }

    private static String chinese(int length) {
        return "字".repeat(length);
    }
}
