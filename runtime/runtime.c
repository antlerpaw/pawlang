#define _GNU_SOURCE
/* PawLang runtime: linked into every compiled PawLang program.
 * Provides arrays, strings, file I/O and the agent primitives.
 * The compiler itself emits plain x86-64 assembly; this file is
 * only the small support library the generated code calls.
 *
 * Bounds checking: array and string indexing, substr ranges,
 * chr byte values and read_bytes counts are checked here and
 * panic loudly (message on stderr, exit code 1) instead of
 * reading or writing out of bounds. All allocations go through
 * checked helpers that panic on overflow or malloc failure
 * instead of dereferencing NULL. There is still no garbage
 * collector and no ownership tracking: strings and arrays are
 * leaked by design, so this is bounds safety, not full memory
 * safety. Panic messages carry the index and length, but no
 * PawLang source file/line, because the code generator does
 * not pass source locations to the runtime yet. */
#include <limits.h>
#include <stdint.h>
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
    /* Compatibility: probing a missing argument returns "".
     * Existing programs (including pawc itself) rely on this,
     * so arg() is deliberately not a panicking accessor. */
    if (i < 0 || i >= g_argc) return "";
    return g_argv[i];
}
void paw_exit(long code) { exit((int)code); }

/* ---- panics and checked allocation ---- */

/* Every bounds or allocation failure ends here: a clear message
 * on stderr and exit code 1, never a silent segfault. */
static void paw_panic_oom(const char *what, size_t bytes) {
    fprintf(stderr,
            "pawlang: panic: out of memory allocating %zu bytes for %s\n",
            bytes, what);
    exit(1);
}

static void *paw_xmalloc(size_t bytes, const char *what) {
    if (bytes == 0) bytes = 1;
    void *p = malloc(bytes);
    if (!p) paw_panic_oom(what, bytes);
    return p;
}

static void *paw_xcalloc(size_t count, size_t size, const char *what) {
    if (size != 0 && count > SIZE_MAX / size) {
        fprintf(stderr,
                "pawlang: panic: allocation size overflow for %s "
                "(%zu elements of %zu bytes)\n",
                what, count, size);
        exit(1);
    }
    void *p = calloc(count ? count : 1, size ? size : 1);
    if (!p) paw_panic_oom(what, count * size);
    return p;
}

static void *paw_xrealloc_array(void *ptr, size_t count, size_t size,
                                const char *what) {
    if (size != 0 && count > SIZE_MAX / size) {
        fprintf(stderr,
                "pawlang: panic: allocation size overflow for %s "
                "(%zu elements of %zu bytes)\n",
                what, count, size);
        exit(1);
    }
    size_t bytes = count * size;
    void *p = realloc(ptr, bytes ? bytes : 1);
    if (!p) paw_panic_oom(what, bytes);
    return p;
}

static char *paw_xstrdup(const char *s, const char *what) {
    char *r = strdup(s);
    if (!r) paw_panic_oom(what, strlen(s) + 1);
    return r;
}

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
    if (la > SIZE_MAX - lb - 1) {
        fprintf(stderr,
                "pawlang: panic: string concatenation size overflow "
                "(%zu + %zu bytes)\n",
                la, lb);
        exit(1);
    }
    char *r = paw_xmalloc(la + lb + 1, "string concatenation");
    memcpy(r, a, la);
    memcpy(r + la, b, lb + 1);
    return r;
}
long paw_char_at(const char *s, long i) {
    /* NULL is treated as the empty string, so every index into
     * it panics with len 0 instead of dereferencing NULL. */
    long n = s ? (long)strlen(s) : 0;
    if (i < 0 || i >= n) {
        fprintf(stderr,
                "pawlang: panic: string index %ld out of bounds (len %ld)\n",
                i, n);
        exit(1);
    }
    return (unsigned char)s[i];
}
const char *paw_substr(const char *s, long start, long len) {
    /* A negative start or length, or a start past the end of the
     * string, panics. A length that runs past the end is clamped
     * to the end of the string (slicing semantics): the compiler
     * lexer and several examples rely on substr(s, i, 2) near the
     * end of input, and clamping can never read out of bounds.
     * start == len(s) with any non-negative length gives "". */
    long n = s ? (long)strlen(s) : 0;
    if (start < 0 || len < 0 || start > n) {
        fprintf(stderr,
                "pawlang: panic: substr start %ld length %ld "
                "out of bounds (len %ld)\n",
                start, len, n);
        exit(1);
    }
    if (len > n - start) len = n - start;
    char *r = paw_xmalloc((size_t)len + 1, "substr");
    if (len > 0) memcpy(r, s + start, (size_t)len);
    r[len] = 0;
    return r;
}
const char *paw_chr(long c) {
    if (c < 0 || c > 255) {
        fprintf(stderr,
                "pawlang: panic: chr value %ld out of bounds "
                "(byte range 0..255)\n",
                c);
        exit(1);
    }
    char *r = paw_xmalloc(2, "chr");
    r[0] = (char)c;
    r[1] = 0;
    return r;
}
const char *paw_int_to_str(long v) {
    char buf[32];
    snprintf(buf, sizeof buf, "%ld", v);
    return paw_xstrdup(buf, "int_to_str");
}

/* ---- files ---- */
const char *paw_read_file(const char *path) {
    if (!path) {
        fprintf(stderr, "pawlang: panic: read_file with null path\n");
        exit(1);
    }
    FILE *f = fopen(path, "rb");
    if (!f) { fprintf(stderr, "pawlang: cannot open %s\n", path); exit(1); }
    if (fseek(f, 0, SEEK_END) != 0) {
        fprintf(stderr, "pawlang: cannot seek in %s\n", path);
        fclose(f);
        exit(1);
    }
    long n = ftell(f);
    if (n < 0 || fseek(f, 0, SEEK_SET) != 0) {
        fprintf(stderr, "pawlang: cannot read %s\n", path);
        fclose(f);
        exit(1);
    }
    if (n == LONG_MAX) {
        fprintf(stderr,
                "pawlang: panic: file %s too large to read (%ld bytes)\n",
                path, n);
        fclose(f);
        exit(1);
    }
    char *buf = paw_xmalloc((size_t)n + 1, "read_file");
    if (n > 0 && fread(buf, 1, (size_t)n, f) != (size_t)n) {
        fprintf(stderr, "pawlang: cannot read %s\n", path);
        fclose(f);
        exit(1);
    }
    buf[n] = 0;
    fclose(f);
    return buf;
}
long paw_write_file(const char *path, const char *content) {
    if (!path) {
        fprintf(stderr, "pawlang: cannot write null path\n");
        return 1;
    }
    FILE *f = fopen(path, "wb");
    if (!f) { fprintf(stderr, "pawlang: cannot write %s\n", path); return 1; }
    int failed = fputs(content ? content : "", f) == EOF;
    if (fclose(f) || failed) {
        fprintf(stderr, "pawlang: cannot write %s\n", path);
        return 1;
    }
    return 0;
}

/* ---- arrays: every element is one 64-bit word ---- */
typedef struct {
    long len;
    long cap;
    long *data;
} PawArray;

static void paw_array_check_live(PawArray *a, const char *op) {
    if (!a) {
        fprintf(stderr, "pawlang: panic: %s on null array\n", op);
        exit(1);
    }
    if (a->len < 0 || a->cap < 0 || a->len > a->cap ||
        (a->cap > 0 && !a->data)) {
        fprintf(stderr,
                "pawlang: panic: corrupt array in %s (len %ld, cap %ld)\n",
                op, a->len, a->cap);
        exit(1);
    }
}

PawArray *paw_array_new(void) {
    PawArray *a = paw_xcalloc(1, sizeof(PawArray), "array");
    a->cap = 8;
    a->data = paw_xrealloc_array(NULL, (size_t)a->cap, sizeof(long),
                                 "array elements");
    return a;
}
void paw_array_push(PawArray *a, long v) {
    paw_array_check_live(a, "push");
    if (a->len >= a->cap) {
        long new_cap;
        if (a->cap == 0) {
            new_cap = 8;
        } else {
            if (a->cap > LONG_MAX / 2) {
                fprintf(stderr,
                        "pawlang: panic: array capacity overflow "
                        "(cap %ld)\n",
                        a->cap);
                exit(1);
            }
            new_cap = a->cap * 2;
        }
        a->data = paw_xrealloc_array(a->data, (size_t)new_cap,
                                     sizeof(long), "array elements");
        a->cap = new_cap;
    }
    a->data[a->len++] = v;
}
long paw_array_pop(PawArray *a) {
    /* pop(arr) builtin: removes and returns the last element.
     * Empty or null arrays panic, never UB. */
    paw_array_check_live(a, "pop");
    if (a->len == 0) {
        fprintf(stderr,
                "pawlang: panic: pop from empty array (len 0)\n");
        exit(1);
    }
    return a->data[--a->len];
}
static void paw_array_check_index(PawArray *a, long i, const char *op) {
    if (!a) {
        fprintf(stderr,
                "pawlang: panic: array index %ld out of bounds "
                "(len 0, null array) on %s\n",
                i, op);
        exit(1);
    }
    paw_array_check_live(a, op);
    if (i < 0 || i >= a->len) {
        fprintf(stderr,
                "pawlang: panic: array index %ld out of bounds "
                "(len %ld) on %s\n",
                i, a->len, op);
        exit(1);
    }
}
long paw_array_get(PawArray *a, long i) {
    paw_array_check_index(a, i, "read");
    return a->data[i];
}
void paw_array_set(PawArray *a, long i, long v) {
    paw_array_check_index(a, i, "write");
    a->data[i] = v;
}
long paw_array_remove(PawArray *a, long i) {
    /* remove(arr, i) builtin: removes and returns element i,
     * shifting later elements left. Null, negative and
     * out-of-bounds indices panic like an array read, never UB. */
    paw_array_check_index(a, i, "remove");
    long v = a->data[i];
    if (i + 1 < a->len)
        memmove(&a->data[i], &a->data[i + 1],
                (size_t)(a->len - i - 1) * sizeof(long));
    a->len--;
    return v;
}
void paw_array_insert(PawArray *a, long i, long v) {
    /* insert(arr, i, v) builtin: inserts v at i, shifting later
     * elements right. i == len appends; null, negative and
     * i > len panic like an array read, never UB. Growth reuses
     * paw_array_push (overflow-checked doubling). */
    if (!a) {
        fprintf(stderr,
                "pawlang: panic: array index %ld out of bounds "
                "(len 0, null array) on insert\n",
                i);
        exit(1);
    }
    paw_array_check_live(a, "insert");
    if (i < 0 || i > a->len) {
        fprintf(stderr,
                "pawlang: panic: array index %ld out of bounds "
                "(len %ld) on insert\n",
                i, a->len);
        exit(1);
    }
    paw_array_push(a, 0);
    if (i + 1 < a->len)
        memmove(&a->data[i + 1], &a->data[i],
                (size_t)(a->len - i - 1) * sizeof(long));
    a->data[i] = v;
}
void paw_array_reverse(PawArray *a) {
    /* reverse(arr) builtin: reverses in place, any element type
     * (every element is one word). Empty and single-element
     * arrays are no-ops; a null array panics like push/pop. */
    paw_array_check_live(a, "reverse");
    long i = 0;
    long j = a->len - 1;
    while (i < j) {
        long tmp = a->data[i];
        a->data[i] = a->data[j];
        a->data[j] = tmp;
        i++;
        j--;
    }
}
static int paw_long_cmp(const void *pa, const void *pb);
void paw_array_sort(PawArray *a) {
    /* sort(arr) builtin: sort an int[] or bool[] in place in
     * ascending numeric order. qsort's comparator uses relational
     * comparisons, avoiding subtraction overflow. Empty arrays are
     * no-ops; null arrays panic like reverse. */
    paw_array_check_live(a, "sort");
    qsort(a->data, (size_t)a->len, sizeof(long), paw_long_cmp);
}
long paw_array_contains(PawArray *a, long v) {
    /* contains(arr, v) builtin: true if some element equals v.
     * Word equality: int/bool by value, nested arrays by identity.
     * Empty is false; a null array panics like reverse. */
    paw_array_check_live(a, "contains");
    for (long i = 0; i < a->len; i++)
        if (a->data[i] == v) return 1;
    return 0;
}
long paw_array_contains_str(PawArray *a, const char *v) {
    /* contains on string[] compares contents, like == on strings
     * (paw_str_eq reads null as empty), not pointer identity. */
    paw_array_check_live(a, "contains");
    for (long i = 0; i < a->len; i++)
        if (paw_str_eq((const char *)a->data[i], v)) return 1;
    return 0;
}
long paw_array_index_of(PawArray *a, long v) {
    /* index_of(arr, v) builtin: first index equal to v, else -1.
     * Word equality like contains: int/bool by value, nested
     * arrays by identity. Empty is -1; null panics. */
    paw_array_check_live(a, "index_of");
    for (long i = 0; i < a->len; i++)
        if (a->data[i] == v) return i;
    return -1;
}
long paw_array_index_of_str(PawArray *a, const char *v) {
    /* index_of on string[] compares contents, like contains. */
    paw_array_check_live(a, "index_of");
    for (long i = 0; i < a->len; i++)
        if (paw_str_eq((const char *)a->data[i], v)) return i;
    return -1;
}
long paw_array_count(PawArray *a, long v) {
    /* count(arr, v) builtin: number of elements equal to v.
     * Word equality like contains: int/bool by value, nested
     * arrays by identity. Empty is 0; null panics. */
    paw_array_check_live(a, "count");
    long n = 0;
    for (long i = 0; i < a->len; i++)
        if (a->data[i] == v) n++;
    return n;
}
long paw_array_countgt(PawArray *a, long v) {
    /* countgt(arr, threshold): number of int/bool elements > threshold. */
    paw_array_check_live(a, "countgt");
    long n = 0;
    for (long i = 0; i < a->len; i++)
        if (a->data[i] > v) n++;
    return n;
}
long paw_array_countlt(PawArray *a, long v) {
    /* countlt(arr, threshold): number of int/bool elements < threshold. */
    paw_array_check_live(a, "countlt");
    long n = 0;
    for (long i = 0; i < a->len; i++)
        if (a->data[i] < v) n++;
    return n;
}
long paw_array_counteq(PawArray *a, long v) {
    /* counteq(arr, threshold): number of int/bool elements == threshold. */
    paw_array_check_live(a, "counteq");
    long n = 0;
    for (long i = 0; i < a->len; i++)
        if (a->data[i] == v) n++;
    return n;
}
long paw_array_count_str(PawArray *a, const char *v) {
    /* count on string[] compares contents, like contains. */
    paw_array_check_live(a, "count");
    long n = 0;
    for (long i = 0; i < a->len; i++)
        if (paw_str_eq((const char *)a->data[i], v)) n++;
    return n;
}
long paw_array_sum(PawArray *a) {
    /* sum(arr) builtin: total of an int[] (bool[] counts true
     * as 1, false as 0, every element is one word). Empty is
     * 0; a null array panics like count. */
    paw_array_check_live(a, "sum");
    long total = 0;
    for (long i = 0; i < a->len; i++)
        total += a->data[i];
    return total;
}
long paw_array_avg(PawArray *a) {
    /* avg(arr) builtin: mean of an int[] (bool[] counts true
     * as 1, false as 0), integer division truncating toward
     * zero like /. Empty and null panic: no mean exists. */
    paw_array_check_live(a, "avg");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: avg on empty array\n");
        exit(1);
    }
    long total = 0;
    for (long i = 0; i < a->len; i++)
        total += a->data[i];
    return total / a->len;
}
static int paw_long_cmp(const void *pa, const void *pb) {
    long a = *(const long *)pa;
    long b = *(const long *)pb;
    return (a > b) - (a < b);
}
long paw_array_median(PawArray *a) {
    /* median(arr) builtin: middle value of an int[] (bool[]
     * counts true as 1, false as 0) after sorting a copy, so
     * the original array is never reordered. Even length is
     * the truncating mean of the two middle values, computed
     * without overflow. Empty and null panic like avg. */
    paw_array_check_live(a, "median");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: median on empty array\n");
        exit(1);
    }
    long *copy = paw_xcalloc((size_t)a->len, sizeof(long),
                             "median copy");
    memcpy(copy, a->data, (size_t)a->len * sizeof(long));
    qsort(copy, (size_t)a->len, sizeof(long), paw_long_cmp);
    long lo = copy[(a->len - 1) / 2];
    long hi = copy[a->len / 2];
    free(copy);
    if (lo == hi) return lo;
    /* Overflow-safe truncating mean of lo and hi: opposite
     * signs cannot overflow when added; same sign halves
     * first and adds the remainders. */
    if ((lo < 0) != (hi < 0)) return (lo + hi) / 2;
    return lo / 2 + hi / 2 + ((lo % 2) + (hi % 2)) / 2;
}
long paw_array_product(PawArray *a) {
    /* product(arr) builtin: product of an int[] (bool[] counts
     * true as 1, false as 0, so any false zeroes it, every
     * element is one word). Empty is 1; a null array panics
     * like sum. Overflow wraps: multiply in unsigned long and
     * cast back, so there is no signed overflow UB. */
    paw_array_check_live(a, "product");
    unsigned long total = 1;
    for (long i = 0; i < a->len; i++)
        total *= (unsigned long)a->data[i];
    return (long)total;
}
long paw_array_min(PawArray *a) {
    /* min(arr) builtin: smallest element of an int[] (bool[]
     * counts true as 1, false as 0, so it is 0 if any element
     * is false, else 1; every element is one word). Empty and
     * null panic like median: no smallest element exists. */
    paw_array_check_live(a, "min");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: min on empty array\n");
        exit(1);
    }
    long best = a->data[0];
    for (long i = 1; i < a->len; i++)
        if (a->data[i] < best) best = a->data[i];
    return best;
}
long paw_array_max(PawArray *a) {
    /* max(arr) builtin: largest element of an int[] (bool[]
     * counts true as 1, false as 0, so it is 1 if any element
     * is true, else 0; every element is one word). Empty and
     * null panic like min: no largest element exists. */
    paw_array_check_live(a, "max");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: max on empty array\n");
        exit(1);
    }
    long best = a->data[0];
    for (long i = 1; i < a->len; i++)
        if (a->data[i] > best) best = a->data[i];
    return best;
}
long paw_array_range(PawArray *a) {
    /* range(arr) builtin: max minus min of an int[] (bool[]
     * counts true as 1, false as 0, so it is 1 for a mixed
     * bool[], else 0). Empty and null panic like min/max.
     * Result wraps in i32 to match the wasm backend. */
    paw_array_check_live(a, "range");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: range on empty array\n");
        exit(1);
    }
    long lo = a->data[0];
    long hi = a->data[0];
    for (long i = 1; i < a->len; i++) {
        if (a->data[i] < lo) lo = a->data[i];
        if (a->data[i] > hi) hi = a->data[i];
    }
    return (long)(int)(hi - lo);
}
long paw_array_mode(PawArray *a) {
    /* mode(arr) builtin: most frequent element of an int[]
     * (bool[] counts true as 1, false as 0). A tie resolves
     * to the smallest value among the most frequent. The
     * original array is never reordered. Empty and null
     * panic like min/max/range. */
    paw_array_check_live(a, "mode");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: mode on empty array\n");
        exit(1);
    }
    long best = a->data[0];
    long best_count = 0;
    for (long i = 0; i < a->len; i++) {
        long count = 0;
        for (long j = 0; j < a->len; j++)
            if (a->data[j] == a->data[i]) count++;
        if (count > best_count ||
            (count == best_count && a->data[i] < best)) {
            best = a->data[i];
            best_count = count;
        }
    }
    return best;
}
long paw_array_unique(PawArray *a) {
    /* unique(arr) builtin: number of distinct elements of
     * an int[] (bool[] counts true as 1, false as 0, so at
     * most 2). Empty is 0; a null array panics like sum.
     * The original array is never reordered. */
    paw_array_check_live(a, "unique");
    long count = 0;
    for (long i = 0; i < a->len; i++) {
        int seen = 0;
        for (long j = 0; j < i; j++)
            if (a->data[j] == a->data[i]) seen = 1;
        if (!seen) count++;
    }
    return count;
}
long paw_array_variance(PawArray *a) {
    /* variance(arr) builtin: population variance of an
     * int[] (bool[] counts true as 1, false as 0), exact
     * formula (n*sum(x*x) - sum(x)^2) / (n*n), division
     * truncating toward zero. The original array is never
     * reordered. Empty and null panic like avg. All i64
     * intermediates wrap identically to the wasm backend:
     * compute in unsigned long and cast back, so there is
     * no signed overflow UB, and the result wraps in i32. */
    paw_array_check_live(a, "variance");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: variance on empty array\n");
        exit(1);
    }
    unsigned long n = (unsigned long)a->len;
    unsigned long sum = 0;
    unsigned long sumsq = 0;
    for (long i = 0; i < a->len; i++) {
        unsigned long x = (unsigned long)a->data[i];
        sum += x;
        sumsq += x * x;
    }
    long numerator = (long)(n * sumsq - sum * sum);
    long denominator = (long)(n * n);
    return (long)(int)(numerator / denominator);
}
long paw_array_stddev(PawArray *a) {
    /* stddev(arr): floor(sqrt(variance(arr))) with the exact
     * variance i64 wrapping above; variance <= 0 (zero, or a
     * wrapped-negative big case) gives 0. Original kept. */
    paw_array_check_live(a, "stddev");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: stddev on empty array\n");
        exit(1);
    }
    unsigned long n = (unsigned long)a->len;
    unsigned long sum = 0;
    unsigned long sumsq = 0;
    for (long i = 0; i < a->len; i++) {
        unsigned long x = (unsigned long)a->data[i];
        sum += x;
        sumsq += x * x;
    }
    long var = (long)(int)((long)(n * sumsq - sum * sum) / (long)(n * n));
    if (var <= 0) return 0;
    long lo = 0;
    long hi = 46341;
    while (lo < hi) {
        long mid = (lo + hi + 1) / 2;
        if (mid * mid <= var) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}
long paw_array_rms(PawArray *a) {
    /* rms(arr): floor(sqrt(sum(x*x)/n)), division truncating
     * toward zero, with i64 wrapping like variance above;
     * mean <= 0 (zero, or a wrapped-negative big case)
     * gives 0. Original kept, result wraps in i32. */
    paw_array_check_live(a, "rms");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: rms on empty array\n");
        exit(1);
    }
    unsigned long sumsq = 0;
    for (long i = 0; i < a->len; i++) {
        unsigned long x = (unsigned long)a->data[i];
        sumsq += x * x;
    }
    long mean = (long)sumsq / a->len;
    if (mean <= 0) return 0;
    long lo = 0;
    long hi = 2147483648L;
    while (lo < hi) {
        long mid = (lo + hi + 1) / 2;
        if (mid * mid <= mean) lo = mid;
        else hi = mid - 1;
    }
    return (long)(int)lo;
}
long paw_array_sumsq(PawArray *a) {
    /* sumsq(arr): sum(x*x) of an int[] (bool[] counts true
     * as 1, false as 0). Empty is 0; a null array panics
     * like sum/unique. The original array is never
     * reordered. The i64 intermediate wraps identically to
     * the wasm backend: compute in unsigned long and cast
     * back, so there is no signed overflow UB, and the
     * result wraps in i32. */
    paw_array_check_live(a, "sumsq");
    unsigned long total = 0;
    for (long i = 0; i < a->len; i++) {
        unsigned long x = (unsigned long)a->data[i];
        total += x * x;
    }
    return (long)(int)total;
}
long paw_array_sumabs(PawArray *a) {
    /* sumabs(arr): sum of absolute values of an int[]
     * (bool[] counts true as 1, false as 0). Empty is 0; a
     * null array panics like sum/unique/sumsq. The original
     * array is never reordered. Each element is widened to
     * i64 before abs, so abs(INT_MIN) is 2147483648 in the
     * i64 intermediate (which wraps identically to the wasm
     * backend, computed in unsigned long so there is no
     * signed overflow UB), and the result wraps in i32, so
     * a lone INT_MIN gives INT_MIN back. */
    paw_array_check_live(a, "sumabs");
    unsigned long total = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        total += ax;
    }
    return (long)(int)total;
}
long paw_array_meanabs(PawArray *a) {
    /* meanabs(arr): mean of absolute values of an int[]
     * (bool[] counts true as 1, false as 0), sum(abs(x))/len
     * with division truncating toward zero. Empty and null
     * panic like avg: no mean exists. The original array is
     * never reordered. Each element is widened to i64 before
     * abs, so abs(INT_MIN) is 2147483648 in the i64
     * intermediate (which wraps identically to the wasm
     * backend, computed in unsigned long so there is no
     * signed overflow UB). The wrapped total is read back as
     * a signed i64 before dividing, so if it wrapped
     * negative the division still truncates toward zero,
     * exactly like the wasm i64.div_s, and the result wraps
     * in i32, so a lone INT_MIN gives INT_MIN back. */
    paw_array_check_live(a, "meanabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: meanabs on empty array\n");
        exit(1);
    }
    unsigned long total = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        total += ax;
    }
    return (long)(int)((long)total / a->len);
}
long paw_array_maxabs(PawArray *a) {
    /* maxabs(arr): maximum absolute value of an int[]
     * (bool[] counts true as 1, false as 0), max(abs(x)).
     * Empty and null panic like avg: no maximum exists.
     * The original array is never reordered. Each element
     * is widened to i64 before abs, so abs(INT_MIN) is
     * 2147483648 in the i64 intermediate (computed in
     * unsigned long so there is no signed overflow UB,
     * identically to the wasm backend), and the result
     * wraps in i32, so a lone INT_MIN gives INT_MIN back. */
    paw_array_check_live(a, "maxabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: maxabs on empty array\n");
        exit(1);
    }
    unsigned long best = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        if (ax > best) best = ax;
    }
    return (long)(int)best;
}
long paw_array_minabs(PawArray *a) {
    /* minabs(arr): minimum absolute value of an int[]
     * (bool[] counts true as 1, false as 0), min(abs(x)).
     * Empty and null panic like avg: no minimum exists.
     * The original array is never reordered. Each element
     * is widened to i64 before abs, so abs(INT_MIN) is
     * 2147483648 in the i64 intermediate (computed in
     * unsigned long so there is no signed overflow UB,
     * identically to the wasm backend), and the result
     * wraps in i32, so a lone INT_MIN gives INT_MIN back. */
    paw_array_check_live(a, "minabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: minabs on empty array\n");
        exit(1);
    }
    unsigned long best = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        if (i == 0 || ax < best) best = ax;
    }
    return (long)(int)best;
}
long paw_array_argmin(PawArray *a) {
    /* argmin(arr): first index of the smallest element of
     * an int[] (bool[] counts true as 1, false as 0).
     * Ties keep the first index. Empty and null panic
     * like min: no smallest element exists. The original
     * array is never reordered. */
    paw_array_check_live(a, "argmin");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: argmin on empty array\n");
        exit(1);
    }
    long best = 0;
    for (long i = 1; i < a->len; i++) {
        if (a->data[i] < a->data[best]) best = i;
    }
    return best;
}
long paw_array_argmax(PawArray *a) {
    /* argmax(arr): first index of the largest element of
     * an int[] (bool[] counts true as 1, false as 0).
     * Ties keep the first index. Empty and null panic
     * like max: no largest element exists. The original
     * array is never reordered. */
    paw_array_check_live(a, "argmax");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: argmax on empty array\n");
        exit(1);
    }
    long best = 0;
    for (long i = 1; i < a->len; i++) {
        if (a->data[i] > a->data[best]) best = i;
    }
    return best;
}
long paw_array_argmaxabs(PawArray *a) {
    /* argmaxabs(arr): first index of the element with the
     * largest absolute value of an int[] (bool[] counts
     * true as 1, false as 0). Ties keep the first index.
     * Empty and null panic like maxabs: no largest exists.
     * The original array is never reordered. Each element
     * is widened to i64 before abs, so abs(INT_MIN) is
     * 2147483648 in the i64 intermediate (computed in
     * unsigned long so there is no signed overflow UB,
     * identically to the wasm backend), so INT_MIN wins
     * over INT_MAX. */
    paw_array_check_live(a, "argmaxabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: argmaxabs on empty array\n");
        exit(1);
    }
    long best = 0;
    unsigned long best_abs = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        if (ax > best_abs) { best_abs = ax; best = i; }
    }
    return best;
}
long paw_array_argminabs(PawArray *a) {
    /* argminabs(arr): first index of the element with the
     * smallest absolute value of an int[] (bool[] counts
     * true as 1, false as 0). Ties keep the first index.
     * Empty and null panic like minabs: no smallest exists.
     * The original array is never reordered. Each element
     * is widened to i64 before abs, so abs(INT_MIN) is
     * 2147483648 in the i64 intermediate (computed in
     * unsigned long so there is no signed overflow UB,
     * identically to the wasm backend), so INT_MIN loses
     * to 0 and INT_MAX wins over INT_MIN. */
    paw_array_check_live(a, "argminabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: argminabs on empty array\n");
        exit(1);
    }
    long best = 0;
    unsigned long best_abs = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        if (i == 0 || ax < best_abs) { best_abs = ax; best = i; }
    }
    return best;
}
static int paw_ulong_cmp(const void *pa, const void *pb) {
    unsigned long a = *(const unsigned long *)pa;
    unsigned long b = *(const unsigned long *)pb;
    return (a > b) - (a < b);
}
long paw_array_medianabs(PawArray *a) {
    /* medianabs(arr): median of the absolute values of an
     * int[] (bool[] counts true as 1, false as 0), after
     * sorting a copy of abs(x), so the original array is
     * never reordered. Each element is widened to i64
     * before abs, so abs(INT_MIN) is 2147483648 in the
     * i64 intermediate (computed in unsigned long so
     * there is no signed overflow UB, identically to the
     * wasm backend). Odd length is the middle abs value;
     * even length is the truncating mean of the two
     * middle abs values, computed in i64, and the result
     * wraps in i32, so a lone INT_MIN and [INT_MIN,
     * INT_MIN] give INT_MIN back and [INT_MIN, 0] gives
     * 1073741824. Empty and null panic like median. */
    paw_array_check_live(a, "medianabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: medianabs on empty array\n");
        exit(1);
    }
    unsigned long *copy = paw_xcalloc((size_t)a->len,
                                      sizeof(unsigned long),
                                      "medianabs copy");
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        copy[i] = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                        : (unsigned long)x;
    }
    qsort(copy, (size_t)a->len, sizeof(unsigned long),
          paw_ulong_cmp);
    unsigned long lo = copy[(a->len - 1) / 2];
    unsigned long hi = copy[a->len / 2];
    free(copy);
    return (long)(int)((lo + hi) / 2);
}
long paw_array_modeabs(PawArray *a) {
    /* modeabs(arr): most frequent absolute value of an
     * int[] (bool[] counts true as 1, false as 0), so -3
     * and 3 count together and the result is the abs
     * value itself. A tie resolves to the smallest abs
     * value among the most frequent, like mode. The
     * original array is never reordered. Each element is
     * widened to i64 before abs, so abs(INT_MIN) is
     * 2147483648 in the i64 intermediate (computed in
     * unsigned long so there is no signed overflow UB,
     * identically to the wasm backend) and the result
     * wraps in i32, so a lone INT_MIN gives INT_MIN
     * back. Empty and null panic like mode. */
    paw_array_check_live(a, "modeabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: modeabs on empty array\n");
        exit(1);
    }
    unsigned long best = 0;
    long best_count = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        long count = 0;
        for (long j = 0; j < a->len; j++) {
            long y = a->data[j];
            unsigned long ay = y < 0
                ? (unsigned long)(-(y + 1)) + 1UL
                : (unsigned long)y;
            if (ay == ax) count++;
        }
        if (count > best_count ||
            (count == best_count && ax < best)) {
            best = ax;
            best_count = count;
        }
    }
    return (long)(int)best;
}
long paw_array_rangeabs(PawArray *a) {
    /* rangeabs(arr): max absolute value minus min absolute
     * value of an int[] (bool[] counts true as 1, false as
     * 0), like range over abs(x). The original array is
     * never reordered. Each element is widened to i64
     * before abs, so abs(INT_MIN) is 2147483648 in the i64
     * intermediate (computed in unsigned long so there is
     * no signed overflow UB, identically to the wasm
     * backend) and the difference wraps in i32, so
     * [INT_MIN, 0] gives INT_MIN back and
     * [INT_MIN, INT_MAX] gives 1. A single element gives
     * 0. Empty and null panic like range. */
    paw_array_check_live(a, "rangeabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: rangeabs on empty array\n");
        exit(1);
    }
    unsigned long lo = 0;
    unsigned long hi = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        if (i == 0 || ax < lo) lo = ax;
        if (i == 0 || ax > hi) hi = ax;
    }
    return (long)(int)(hi - lo);
}
long paw_array_productabs(PawArray *a) {
    /* productabs(arr): product of the absolute values of
     * an int[] (bool[] counts true as 1, false as 0, so
     * any false zeroes it), like product over abs(x). The
     * original array is never reordered. Empty is 1, like
     * product; a null array panics like product. Each
     * element is widened to i64 before abs, so
     * abs(INT_MIN) is 2147483648 in the i64 intermediate
     * (computed in unsigned long so there is no signed
     * overflow UB, identically to the wasm backend),
     * multiplication wraps like product, and the result
     * wraps in i32, so [INT_MIN] gives INT_MIN back,
     * [-2, 3] gives 6 and [0, -5] gives 0. */
    paw_array_check_live(a, "productabs");
    unsigned long total = 1;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        total *= ax;
    }
    return (long)(int)total;
}
long paw_array_uniqueabs(PawArray *a) {
    /* uniqueabs(arr): number of distinct absolute values
     * of an int[] (bool[] counts true as 1, false as 0, so
     * at most 2), like unique over abs(x), so -3 and 3 are
     * one value. The original array is never reordered.
     * Empty is 0, like unique; a null array panics like
     * unique. Each element is widened to i64 before abs,
     * so abs(INT_MIN) is 2147483648 in the i64 intermediate
     * (computed in unsigned long so there is no signed
     * overflow UB, identically to the wasm backend), so
     * INT_MIN and INT_MAX are distinct absolute values. */
    paw_array_check_live(a, "uniqueabs");
    long count = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        int seen = 0;
        for (long j = 0; j < i; j++) {
            long y = a->data[j];
            unsigned long ay = y < 0 ? (unsigned long)(-(y + 1)) + 1UL
                                     : (unsigned long)y;
            if (ay == ax) seen = 1;
        }
        if (!seen) count++;
    }
    return count;
}
long paw_array_countabs(PawArray *a, long v) {
    /* countabs(arr, value): number of elements of an int[]
     * (bool[] counts true as 1, false as 0) whose absolute
     * value equals abs(value), so -3 and 3 both match value
     * 3 and value -3, and countabs(boolarr, -1) counts the
     * trues. Like count over abs(x) vs abs(value). The
     * original array is never reordered. Empty is 0, like
     * count; a null array panics like count. Each element
     * and the value are widened to i64 before abs, so
     * abs(INT_MIN) is 2147483648 in the i64 intermediate
     * (computed in unsigned long so there is no signed
     * overflow UB, identically to the wasm backend), so
     * countabs([INT_MIN], INT_MIN) is 1 and
     * countabs([INT_MIN], INT_MAX) is 0. */
    paw_array_check_live(a, "countabs");
    unsigned long av = v < 0 ? (unsigned long)(-(v + 1)) + 1UL
                             : (unsigned long)v;
    long count = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        if (ax == av) count++;
    }
    return count;
}
long paw_array_containsabs(PawArray *a, long v) {
    /* containsabs(arr, value): true if some element of an
     * int[] (bool[] counts true as 1, false as 0) has
     * absolute value equal to abs(value), so -3 and 3 both
     * match value 3 and value -3, and
     * containsabs(boolarr, -1) is true when some element
     * is true. Like contains over abs(x) vs abs(value).
     * The original array is never reordered. Empty is
     * false, like contains; a null array panics like
     * contains. Each element and the value are widened to
     * i64 before abs, so abs(INT_MIN) is 2147483648 in
     * the i64 intermediate (computed in unsigned long so
     * there is no signed overflow UB, identically to the
     * wasm backend), so containsabs([INT_MIN], INT_MIN)
     * is true and containsabs([INT_MIN], INT_MAX) is
     * false. */
    paw_array_check_live(a, "containsabs");
    unsigned long av = v < 0 ? (unsigned long)(-(v + 1)) + 1UL
                             : (unsigned long)v;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        if (ax == av) return 1;
    }
    return 0;
}
long paw_array_indexofabs(PawArray *a, long v) {
    /* indexofabs(arr, value): first index whose element of
     * an int[] (bool[] true=1, false=0) has absolute value
     * equal to abs(value), or -1; -3 and 3 both match 3
     * and -3, indexofabs(boolarr, -1) finds first true.
     * Like index_of over abs(x) vs abs(value). Original
     * never reordered. Empty is -1, null panics. i64/ulong
     * abs so abs(INT_MIN)=2147483648, distinct INT_MAX. */
    paw_array_check_live(a, "indexofabs");
    unsigned long av = v < 0 ? (unsigned long)(-(v + 1)) + 1UL
                             : (unsigned long)v;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        if (ax == av) return i;
    }
    return -1;
}
long paw_array_lastindexofabs(PawArray *a, long v) {
    /* lastindexofabs(arr, value): last index whose element
     * of an int[] (bool[] true=1, false=0) has absolute
     * value equal to abs(value), or -1; -3 and 3 both match
     * 3 and -3, lastindexofabs(boolarr, -1) finds last
     * true. Like indexofabs scanning all. Original never
     * reordered. Empty is -1, null panics. i64/ulong abs
     * so abs(INT_MIN)=2147483648, distinct INT_MAX. */
    paw_array_check_live(a, "lastindexofabs");
    unsigned long av = v < 0 ? (unsigned long)(-(v + 1)) + 1UL
                             : (unsigned long)v;
    long found = -1;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        if (ax == av) found = i;
    }
    return found;
}
long paw_array_varianceabs(PawArray *a) {
    /* varianceabs(arr): population variance of absolute
     * values of an int[] (bool[] true=1, false=0), exact
     * (n*sum(ax*ax) - sum(ax)^2) / (n*n) trunc0, ax=abs(x)
     * widened to i64 so abs(INT_MIN)=2147483648 and
     * varianceabs([-3, 3])=0, varianceabs([INT_MIN, 0])=0,
     * varianceabs([INT_MAX, 0])=-1073741824. Original
     * never reordered. Empty and null panic like variance.
     * Unsigned i64 intermediates wrap like wasm, result
     * wraps i32. */
    paw_array_check_live(a, "varianceabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: varianceabs on empty array\n");
        exit(1);
    }
    unsigned long n = (unsigned long)a->len;
    unsigned long sum = 0;
    unsigned long sumsq = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        sum += ax;
        sumsq += ax * ax;
    }
    long numerator = (long)(n * sumsq - sum * sum);
    long denominator = (long)(n * n);
    return (long)(int)(numerator / denominator);
}
long paw_array_stddevabs(PawArray *a) {
    /* stddevabs(arr): floor(sqrt(varianceabs(arr))) exactly
     * like stddev over variance: the exact variance of
     * absolute values in i64 (ax=abs(x) widened, so
     * abs(INT_MIN)=2147483648) wraps in i32 first, and a
     * wrapped variance <= 0 (zero, or negative on a big
     * array) gives 0, so stddevabs([-3, 3])=0,
     * stddevabs([0, 4])=2, stddevabs([0, 2])=1,
     * stddevabs([INT_MIN, 0])=0 and
     * stddevabs([INT_MAX, 0])=0 because varianceabs there
     * wraps to -1073741824. Bool[] true=1, false=0.
     * Original never reordered. Empty and null panic like
     * stddev. Unsigned i64 intermediates wrap like wasm. */
    paw_array_check_live(a, "stddevabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: stddevabs on empty array\n");
        exit(1);
    }
    unsigned long n = (unsigned long)a->len;
    unsigned long sum = 0;
    unsigned long sumsq = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        sum += ax;
        sumsq += ax * ax;
    }
    long var = (long)(int)((long)(n * sumsq - sum * sum) / (long)(n * n));
    if (var <= 0) return 0;
    long lo = 0;
    long hi = 46341;
    while (lo < hi) {
        long mid = (lo + hi + 1) / 2;
        if (mid * mid <= var) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}
long paw_array_rmsabs(PawArray *a) {
    /* rmsabs(arr): floor(sqrt(sum(abs(x)^2)/n)) exactly
     * like rms over squares of absolute values, division
     * truncating toward zero; mean <= 0 (zero, or a
     * wrapped-negative big case) gives 0, so
     * rmsabs([-3, 4])=3, rmsabs([3, 4])=3,
     * rmsabs([-5])=5, rmsabs([0, 0])=0 and a mixed
     * bool[] is 0 while [true, true] is 1. Each element
     * is widened to i64 before abs, so
     * abs(INT_MIN)=2147483648, i64 intermediates wrap
     * like rms, and the result wraps in i32, so
     * rmsabs([INT_MIN])=INT_MIN (sqrt(2^62)=2147483648
     * wraps), rmsabs([INT_MAX, 0])=1518500249 and
     * rmsabs([INT_MIN, 0])=1518500249. Bool[] true=1,
     * false=0. Original never reordered. Empty and null
     * panic like rms. Unsigned i64 intermediates wrap
     * like wasm. */
    paw_array_check_live(a, "rmsabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: rmsabs on empty array\n");
        exit(1);
    }
    unsigned long sumsq = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        sumsq += ax * ax;
    }
    long mean = (long)sumsq / a->len;
    if (mean <= 0) return 0;
    long lo = 0;
    long hi = 2147483648L;
    while (lo < hi) {
        long mid = (lo + hi + 1) / 2;
        if (mid * mid <= mean) lo = mid;
        else hi = mid - 1;
    }
    return (long)(int)lo;
}
long paw_array_sumsqabs(PawArray *a) {
    /* sumsqabs(arr): sum(abs(x)^2) of an int[] (bool[]
     * counts true as 1, false as 0), exactly like sumsq
     * over absolute values, so sumsqabs([-3, 4])=25,
     * sumsqabs([3, 4])=25, sumsqabs([-5])=25,
     * sumsqabs([0, 0])=0 and a mixed bool[] is 2 while
     * [true, true, true] is 3. Empty is 0 like sumsq; a
     * null array panics like sumsq. The original array is
     * never reordered. Each element is widened to i64
     * before abs, so abs(INT_MIN)=2147483648, i64
     * intermediates wrap like sumsq (computed in unsigned
     * long so there is no signed overflow UB), and the
     * result wraps in i32, so sumsqabs([INT_MIN])=0
     * (2^62 wraps), sumsqabs([INT_MAX, 0])=1 and
     * sumsqabs([INT_MIN, 0])=0. */
    paw_array_check_live(a, "sumsqabs");
    unsigned long total = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        total += ax * ax;
    }
    return (long)(int)total;
}
long paw_array_midrangeabs(PawArray *a) {
    /* midrangeabs(arr): midrange of the absolute values of
     * an int[] (bool[] counts true as 1, false as 0),
     * (min(abs(x)) + max(abs(x))) / 2 truncating toward
     * zero, so midrangeabs([-3, 4])=3 (ax 3 and 4),
     * midrangeabs([3, 4])=3, midrangeabs([-5])=5,
     * midrangeabs([0, 0])=0 and a mixed bool[] is 0 while
     * [true, true] is 1. The original array is never
     * reordered. Each element is widened to i64 before
     * abs, so abs(INT_MIN)=2147483648 in the i64
     * intermediate (computed in unsigned long so there is
     * no signed overflow UB, identically to the wasm
     * backend) and the result wraps in i32, so
     * midrangeabs([INT_MIN])=INT_MIN,
     * midrangeabs([INT_MAX, 0])=1073741823 and
     * midrangeabs([INT_MIN, 0])=1073741824. Empty and
     * null panic like rangeabs. */
    paw_array_check_live(a, "midrangeabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: midrangeabs on empty array\n");
        exit(1);
    }
    unsigned long lo = 0;
    unsigned long hi = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        if (i == 0 || ax < lo) lo = ax;
        if (i == 0 || ax > hi) hi = ax;
    }
    return (long)(int)((lo + hi) / 2);
}
long paw_array_meandevabs(PawArray *a) {
    /* meandevabs(arr): mean absolute deviation of the
     * absolute values of an int[] (bool[] counts true as
     * 1, false as 0). First meanabs is kept in i64:
     * trunc(sum(abs(x))/n), exactly like meanabs except
     * the mean is not wrapped in i32 before the second
     * pass. Then the result is
     * trunc(sum(|abs(x) - meanabs|)/n), so
     * meandevabs([0, 4])=2 (meanabs 2, deviations 2 and
     * 2), meandevabs([0, -4, 4, 8])=2,
     * meandevabs([-3, 4])=0 (meanabs 3, deviations 0 and
     * 1), meandevabs([3, 4])=0, meandevabs([-5])=0,
     * meandevabs([0, 0])=0 and a mixed bool[] is 0 while
     * [true, true] is 0. The original array is never
     * reordered. Each element is widened to i64 before
     * abs, so abs(INT_MIN)=2147483648 in the i64
     * intermediate (computed in unsigned long so there is
     * no signed overflow UB, identically to the wasm
     * backend); both sums wrap in i64 and are read back
     * as signed i64 before dividing truncating toward
     * zero, exactly like meanabs and the wasm i64.div_s,
     * and the result wraps in i32, so
     * meandevabs([INT_MIN])=0 (meanabs 2147483648 in i64,
     * deviation 0), meandevabs([INT_MAX, 0])=1073741823
     * and meandevabs([INT_MIN, 0])=1073741824. Empty and
     * null panic like meanabs. */
    paw_array_check_live(a, "meandevabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: meandevabs on empty array\n");
        exit(1);
    }
    unsigned long total = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        total += ax;
    }
    long mean = (long)total / a->len;
    unsigned long dev_total = 0;
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        unsigned long ax = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                                 : (unsigned long)x;
        unsigned long diff = ax - (unsigned long)mean;
        if ((long)diff < 0) diff = 0UL - diff;
        dev_total += diff;
    }
    return (long)(int)((long)dev_total / a->len);
}
long paw_array_madabs(PawArray *a) {
    /* madabs(arr): median absolute deviation of the
     * absolute values of an int[] (bool[] counts true as
     * 1, false as 0), that is median(|abs(x) - center|)
     * where center is medianabs kept in i64: after
     * sorting a copy of abs(x), the middle abs value for
     * odd length and the truncating mean of the two
     * middle abs values for even length, exactly like
     * medianabs except the center is not wrapped in i32
     * before the deviations, like meanabs is kept in i64
     * in meandevabs. The deviations are then sorted in
     * the same copy and their median is taken the same
     * way (odd middle, even truncating mean of the two
     * middle deviations in i64), so madabs([0, 4])=2
     * (center 2, deviations 2 and 2),
     * madabs([0, -4, 4, 8])=2 (center 4, deviations 4,
     * 0, 0, 4), madabs([0, 0, -10])=0 (center 0,
     * deviations 0, 0, 10), madabs([0, -3])=1 (center 1,
     * deviations 1 and 2, truncating mean 1),
     * madabs([-3, 4])=0 (center 3, deviations 0 and 1),
     * madabs([3, 4])=0, madabs([-5])=0,
     * madabs([0, 0])=0 and a mixed bool[] is 0 while
     * [true, true] is 0. The original array is never
     * reordered. Each element is widened to i64 before
     * abs, so abs(INT_MIN)=2147483648 in the i64
     * intermediate (computed in unsigned long so there
     * is no signed overflow UB, identically to the wasm
     * backend) and the result wraps in i32, so
     * madabs([INT_MIN])=0 (center 2147483648 in i64,
     * deviation 0), madabs([INT_MIN, INT_MIN])=0,
     * madabs([INT_MAX, 0])=1073741823 and
     * madabs([INT_MIN, 0])=1073741824. Empty and null
     * panic like medianabs. */
    paw_array_check_live(a, "madabs");
    if (a->len == 0) {
        fprintf(stderr, "pawlang: panic: madabs on empty array\n");
        exit(1);
    }
    unsigned long *copy = paw_xcalloc((size_t)a->len,
                                      sizeof(unsigned long),
                                      "madabs copy");
    for (long i = 0; i < a->len; i++) {
        long x = a->data[i];
        copy[i] = x < 0 ? (unsigned long)(-(x + 1)) + 1UL
                        : (unsigned long)x;
    }
    qsort(copy, (size_t)a->len, sizeof(unsigned long),
          paw_ulong_cmp);
    unsigned long center = (copy[(a->len - 1) / 2] +
                            copy[a->len / 2]) / 2;
    for (long i = 0; i < a->len; i++) {
        copy[i] = copy[i] >= center ? copy[i] - center
                                    : center - copy[i];
    }
    qsort(copy, (size_t)a->len, sizeof(unsigned long),
          paw_ulong_cmp);
    unsigned long lo = copy[(a->len - 1) / 2];
    unsigned long hi = copy[a->len / 2];
    free(copy);
    return (long)(int)((lo + hi) / 2);
}
long paw_array_len(PawArray *a) {
    /* An uninitialised array global is NULL; len of it is 0.
     * Indexing or pushing it still panics above. */
    if (!a) return 0;
    paw_array_check_live(a, "len");
    return a->len;
}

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
    if (count < 0) {
        fprintf(stderr,
                "pawlang: panic: read_bytes count %ld out of bounds "
                "(must be >= 0)\n",
                count);
        exit(1);
    }
    if (count == LONG_MAX) {
        fprintf(stderr,
                "pawlang: panic: read_bytes count %ld too large\n",
                count);
        exit(1);
    }
    char *buf = paw_xmalloc((size_t)count + 1, "read_bytes");
    size_t got = count > 0 ? fread(buf, 1, (size_t)count, stdin) : 0;
    if (got < (size_t)count) g_stdin_eof = 1;
    buf[got] = 0;
    return buf;
}
long paw_stdin_eof(void) { return g_stdin_eof; }
void paw_write_stdout(const char *s) {
    if (fputs(s ? s : "", stdout) == EOF || fflush(stdout)) {
        fprintf(stderr, "pawlang: cannot write stdout\n");
        exit(1);
    }
}
void paw_write_stderr(const char *s) {
    fputs(s ? s : "", stderr);
}
long paw_str_to_int(const char *s) { return s ? strtol(s, NULL, 10) : 0; }
long paw_exec(const char *cmd) { int rc = system(cmd ? cmd : ""); return rc == -1 ? -1 : WEXITSTATUS(rc); }
const char *paw_getenv(const char *name) { const char *v = name ? getenv(name) : NULL; return v ? v : ""; }
