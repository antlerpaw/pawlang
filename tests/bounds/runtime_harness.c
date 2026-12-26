/* Direct runtime checks for paths PawLang source cannot reach yet:
 * pop (no builtin yet), null arrays, and overflow-sized requests.
 * Linked with runtime/runtime.c, which provides main() and calls
 * paw_main() below with the mode as argv[1]. Panic modes must exit
 * with code 1 and a "pawlang: panic:" message, never segfault. */
#include <limits.h>
#include <stdio.h>
#include <string.h>

typedef struct PawArray PawArray;
PawArray *paw_array_new(void);
void paw_array_push(PawArray *a, long v);
long paw_array_pop(PawArray *a);
long paw_array_get(PawArray *a, long i);
void paw_array_set(PawArray *a, long i, long v);
long paw_array_len(PawArray *a);
const char *paw_substr(const char *s, long start, long len);
const char *paw_read_bytes(long count);
long paw_arg_count(void);
const char *paw_arg(long i);

long paw_main(void) {
    const char *mode = paw_arg_count() > 1 ? paw_arg(1) : "";

    if (strcmp(mode, "valid") == 0) {
        PawArray *a = paw_array_new();
        paw_array_push(a, 7);
        paw_array_push(a, 8);
        if (paw_array_len(a) != 2) return 2;
        if (paw_array_pop(a) != 8) return 3;
        if (paw_array_pop(a) != 7) return 4;
        if (paw_array_len(a) != 0) return 5;
        if (paw_array_len(NULL) != 0) return 6;
        /* A huge substr length clamps without overflowing start+len. */
        if (strcmp(paw_substr("paw", 1, LONG_MAX), "aw") != 0) return 7;
        printf("runtime-harness-valid-ok\n");
        return 0;
    }
    if (strcmp(mode, "pop-empty") == 0) {
        PawArray *a = paw_array_new();
        printf("%ld\n", paw_array_pop(a));
        return 0;
    }
    if (strcmp(mode, "push-null") == 0) {
        paw_array_push(NULL, 1);
        return 0;
    }
    if (strcmp(mode, "get-null") == 0) {
        printf("%ld\n", paw_array_get(NULL, 0));
        return 0;
    }
    if (strcmp(mode, "set-null") == 0) {
        paw_array_set(NULL, 0, 1);
        return 0;
    }
    if (strcmp(mode, "read-bytes-huge") == 0) {
        printf("%s\n", paw_read_bytes(LONG_MAX));
        return 0;
    }
    fprintf(stderr, "unknown harness mode: %s\n", mode);
    return 2;
}
