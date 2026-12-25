#define _GNU_SOURCE
/* PawLang runtime: linked into every compiled PawLang program.
 * Provides arrays, strings, file I/O and the agent primitives.
 * The compiler itself emits plain x86-64 assembly; this file is
 * only the small support library the generated code calls. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>

extern long paw_main(void);

static int g_argc;
static char **g_argv;

int main(int argc, char **argv) {
    g_argc = argc;
    g_argv = argv;
    return (int)paw_main();
}

long paw_arg_count(void) { return g_argc; }
const char *paw_arg(long i) {
    if (i < 0 || i >= g_argc) return "";
    return g_argv[i];
}
void paw_exit(long code) { exit((int)code); }

/* ---- printing / agent primitives ---- */
void paw_print_int(long v) { printf("%ld\n", v); }
void paw_print_string(const char *s) { printf("%s\n", s ? s : ""); }
void paw_print_bool(long v) { printf("%s\n", v ? "true" : "false"); }
void paw_say(const char *s) { printf("\xF0\x9F\x90\xBE %s\n", s ? s : ""); }
void paw_task(const char *s) { printf("[task] %s\n", s ? s : ""); }
void paw_spawn(const char *s) { printf("[spawn] %s\n", s ? s : ""); }

/* ---- strings ---- */
long paw_str_len(const char *s) { return s ? (long)strlen(s) : 0; }
long paw_str_eq(const char *a, const char *b) {
    if (!a) a = "";
    if (!b) b = "";
    return strcmp(a, b) == 0;
}
const char *paw_str_concat(const char *a, const char *b) {
    if (!a) a = "";
    if (!b) b = "";
    size_t la = strlen(a), lb = strlen(b);
    char *r = malloc(la + lb + 1);
    memcpy(r, a, la);
    memcpy(r + la, b, lb + 1);
    return r;
}
long paw_char_at(const char *s, long i) {
    if (!s || i < 0 || i >= (long)strlen(s)) return 0;
    return (unsigned char)s[i];
}
const char *paw_substr(const char *s, long start, long len) {
    if (!s) return "";
    long n = (long)strlen(s);
    if (start < 0) start = 0;
    if (start > n) start = n;
    if (len < 0) len = 0;
    if (start + len > n) len = n - start;
    char *r = malloc(len + 1);
    memcpy(r, s + start, len);
    r[len] = 0;
    return r;
}
const char *paw_chr(long c) {
    char *r = malloc(2);
    r[0] = (char)c;
    r[1] = 0;
    return r;
}
const char *paw_int_to_str(long v) {
    char buf[32];
    snprintf(buf, sizeof buf, "%ld", v);
    return strdup(buf);
}

/* ---- files ---- */
const char *paw_read_file(const char *path) {
    FILE *f = fopen(path, "rb");
    if (!f) { fprintf(stderr, "pawlang: cannot open %s\n", path); exit(1); }
    fseek(f, 0, SEEK_END);
    long n = ftell(f);
    fseek(f, 0, SEEK_SET);
    char *buf = malloc(n + 1);
    if (n > 0 && fread(buf, 1, n, f) != (size_t)n) {
        fprintf(stderr, "pawlang: cannot read %s\n", path);
        exit(1);
    }
    buf[n] = 0;
    fclose(f);
    return buf;
}
long paw_write_file(const char *path, const char *content) {
    FILE *f = fopen(path, "wb");
    if (!f) { fprintf(stderr, "pawlang: cannot write %s\n", path); return 1; }
    fputs(content ? content : "", f);
    fclose(f);
    return 0;
}

/* ---- arrays: every element is one 64-bit word ---- */
typedef struct {
    long len;
    long cap;
    long *data;
} PawArray;

PawArray *paw_array_new(void) {
    PawArray *a = calloc(1, sizeof(PawArray));
    a->cap = 8;
    a->data = malloc(a->cap * sizeof(long));
    return a;
}
void paw_array_push(PawArray *a, long v) {
    if (a->len >= a->cap) {
        a->cap *= 2;
        a->data = realloc(a->data, a->cap * sizeof(long));
    }
    a->data[a->len++] = v;
}
long paw_array_get(PawArray *a, long i) {
    if (!a || i < 0 || i >= a->len) {
        fprintf(stderr, "pawlang: array index %ld out of bounds (len %ld)\n",
                i, a ? a->len : 0);
        exit(1);
    }
    return a->data[i];
}
void paw_array_set(PawArray *a, long i, long v) {
    if (!a || i < 0 || i >= a->len) {
        fprintf(stderr, "pawlang: array index %ld out of bounds (len %ld)\n",
                i, a ? a->len : 0);
        exit(1);
    }
    a->data[i] = v;
}
long paw_array_len(PawArray *a) { return a ? a->len : 0; }

/* ---- stdin/stdout (for tools like the LSP server) ---- */
static int g_stdin_eof;
const char *paw_read_line(void) {
    char *line = NULL;
    size_t cap = 0;
    ssize_t n = getline(&line, &cap, stdin);
    if (n < 0) { g_stdin_eof = 1; free(line); return ""; }
    while (n > 0 && (line[n - 1] == '\n' || line[n - 1] == '\r'))
        line[--n] = 0;
    return line;
}
const char *paw_read_bytes(long count) {
    if (count < 0) count = 0;
    char *buf = malloc(count + 1);
    size_t got = count > 0 ? fread(buf, 1, (size_t)count, stdin) : 0;
    if (got < (size_t)count) g_stdin_eof = 1;
    buf[got] = 0;
    return buf;
}
long paw_stdin_eof(void) { return g_stdin_eof; }
void paw_write_stdout(const char *s) {
    fputs(s ? s : "", stdout);
    fflush(stdout);
}
long paw_str_to_int(const char *s) { return s ? strtol(s, NULL, 10) : 0; }
long paw_exec(const char *cmd) { int rc = system(cmd ? cmd : ""); return rc == -1 ? -1 : WEXITSTATUS(rc); }
const char *paw_getenv(const char *name) { const char *v = name ? getenv(name) : NULL; return v ? v : ""; }
