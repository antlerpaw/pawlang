/* pawc - the PawLang bootstrap compiler, written in C.
 *
 * PawLang is an agent programming language by cwel (Antler & Paw Labs).
 * This compiler is a real, from-scratch compiler: lexer, recursive
 * descent parser and x86-64 assembly code generator. No LLVM, no
 * transpiling to another language. The generated assembly is assembled
 * and linked with runtime/runtime.c by gcc (or any cc).
 *
 * The self-hosted compiler in compiler/pawc.paw implements the same
 * language in PawLang itself and compiles itself.
 *
 * Type codes: 0 void, 1 int, 2 string, 3 bool, 11/12/13 = arrays of those.
 */
#include <stdio.h>
#include <limits.h>
#include <stdlib.h>
#include <string.h>
#include <ctype.h>
#include <stdarg.h>

static _Noreturn void die(const char *msg, const char *detail) {
    fprintf(stderr, "pawc: error: %s%s%s\n", msg, detail ? ": " : "",
            detail ? detail : "");
    exit(1);
}
static char *xstrdup(const char *s) {
    char *r = strdup(s ? s : "");
    if (!r) die("out of memory", NULL);
    return r;
}
static void *xrealloc(void *p, size_t n) {
    void *r = realloc(p, n);
    if (!r) die("out of memory", NULL);
    return r;
}

/* ---------------- lexer ---------------- */
enum { T_EOF, T_IDENT, T_INT, T_STRING, T_SYM };
typedef struct { int kind; char *text; long val; } Token;
static Token *toks;
static int ntoks, tokcap, tokpos;

static void push_tok(int kind, const char *text, long val) {
    if (ntoks >= tokcap) {
        tokcap = tokcap ? tokcap * 2 : 256;
        toks = xrealloc(toks, tokcap * sizeof(Token));
    }
    toks[ntoks].kind = kind;
    toks[ntoks].text = xstrdup(text);
    toks[ntoks].val = val;
    ntoks++;
}

static void lex(const char *src) {
    int i = 0, n = (int)strlen(src);
    while (i < n) {
        char c = src[i];
        if (c == ' ' || c == '\t' || c == '\n' || c == '\r') { i++; continue; }
        if (c == '/' && i + 1 < n && src[i + 1] == '/') {
            while (i < n && src[i] != '\n') i++;
            continue;
        }
        if (isalpha((unsigned char)c) || c == '_') {
            int s = i;
            while (i < n && (isalnum((unsigned char)src[i]) || src[i] == '_')) i++;
            char buf[256];
            int len = i - s;
            if (len > 255) die("identifier longer than 255 bytes", NULL);
            memcpy(buf, src + s, len); buf[len] = 0;
            push_tok(T_IDENT, buf, 0);
            continue;
        }
        if (isdigit((unsigned char)c)) {
            unsigned long v = 0;
            while (i < n && isdigit((unsigned char)src[i])) v = v * 10 + (src[i++] - '0');
            push_tok(T_INT, "", (long)v);
            continue;
        }
        if (c == '"') {
            i++;
            char *buf = xrealloc(NULL, (size_t)n + 1);
            int len = 0;
            while (i < n && src[i] != '"') {
                if (src[i] == '\\' && i + 1 < n) {
                    i++;
                    char e = src[i];
                    buf[len++] = e == 'n' ? '\n' : e == 't' ? '\t' :
                                 e == 'r' ? '\r' : e;
                    i++;
                } else buf[len++] = src[i++];
            }
            if (i >= n) die("unterminated string", NULL);
            i++;
            buf[len] = 0;
            push_tok(T_STRING, buf, 0);
            free(buf);
            continue;
        }
        if (i + 1 < n) {
            char two[3] = { src[i], src[i + 1], 0 };
            if (!strcmp(two, "->") || !strcmp(two, "==") || !strcmp(two, "!=") ||
                !strcmp(two, "<=") || !strcmp(two, ">=") || !strcmp(two, "&&") ||
                !strcmp(two, "||")) {
                push_tok(T_SYM, two, 0);
                i += 2;
                continue;
            }
        }
        if (strchr("(){}[];,=<>+-*/%!:", c)) {
            char one[2] = { c, 0 };
            push_tok(T_SYM, one, 0);
            i++;
            continue;
        }
        char bad[2] = { c, 0 };
        die("unexpected character", bad);
    }
    push_tok(T_EOF, "", 0);
}

/* ---------------- AST / parser ---------------- */
enum {
    N_FN, N_PARAM, N_BLOCK, N_LET, N_ASSIGN, N_INDEX_ASSIGN, N_IF, N_WHILE,
    N_RETURN, N_EXPR_STMT, N_INT, N_STRING, N_BOOL, N_VAR, N_CALL, N_INDEX,
    N_ARRAY, N_BINOP, N_UNOP
};
typedef struct Node {
    int kind;
    long val;          /* int value / type code */
    char *text;        /* name / string literal / operator */
    struct Node *a, *b, *c;
    struct Node *next;
} Node;

static Node *node_new(int kind) {
    Node *nd = calloc(1, sizeof(Node));
    nd->kind = kind;
    nd->text = xstrdup("");
    return nd;
}
static Token *peek(void) { return &toks[tokpos]; }
static Token *advance(void) { return &toks[tokpos++]; }
static int is_sym(const char *s) {
    return peek()->kind == T_SYM && !strcmp(peek()->text, s);
}
static int accept_sym(const char *s) {
    if (is_sym(s)) { tokpos++; return 1; }
    return 0;
}
static void expect_sym(const char *s) {
    if (!accept_sym(s)) die("expected symbol", s);
}
static int is_kw(const char *s) {
    return peek()->kind == T_IDENT && !strcmp(peek()->text, s);
}
static int accept_kw(const char *s) {
    if (is_kw(s)) { tokpos++; return 1; }
    return 0;
}
static char *expect_ident(void) {
    if (peek()->kind != T_IDENT) die("expected identifier, got", peek()->text);
    return xstrdup(advance()->text);
}

static int parse_type(void) {
    char *t = expect_ident();
    int base;
    if (!strcmp(t, "int")) base = 1;
    else if (!strcmp(t, "string")) base = 2;
    else if (!strcmp(t, "bool")) base = 3;
    else if (!strcmp(t, "void")) base = 0;
    else die("unknown type", t);
    while (accept_sym("[")) {
        expect_sym("]");
        if (base % 10 == 0) die("void cannot be an array element", t);
        base += 10;
    }
    return base;
}

static Node *parse_expr(void);
static Node *parse_block(void);

static Node *parse_primary(void) {
    Token *t = peek();
    if (t->kind == T_INT) {
        advance();
        Node *nd = node_new(N_INT); nd->val = t->val; return nd;
    }
    if (t->kind == T_STRING) {
        advance();
        Node *nd = node_new(N_STRING); nd->text = xstrdup(t->text); return nd;
    }
    if (is_kw("true") || is_kw("false")) {
        Node *nd = node_new(N_BOOL);
        nd->val = is_kw("true");
        advance();
        return nd;
    }
    if (accept_sym("(")) {
        Node *e = parse_expr();
        expect_sym(")");
        return e;
    }
    if (accept_sym("[")) {
        Node *nd = node_new(N_ARRAY);
        Node **tail = &nd->a;
        if (!is_sym("]")) {
            for (;;) {
                *tail = parse_expr();
                tail = &(*tail)->next;
                if (!accept_sym(",")) break;
            }
        }
        expect_sym("]");
        return nd;
    }
    if (t->kind == T_IDENT) {
        char *name = expect_ident();
        if (accept_sym("(")) {
            Node *nd = node_new(N_CALL);
            nd->text = name;
            Node **tail = &nd->a;
            if (!is_sym(")")) {
                for (;;) {
                    *tail = parse_expr();
                    tail = &(*tail)->next;
                    if (!accept_sym(",")) break;
                }
            }
            expect_sym(")");
            return nd;
        }
        Node *nd = node_new(N_VAR);
        nd->text = name;
        return nd;
    }
    die("unexpected token in expression", t->text);
    return NULL;
}

static Node *parse_postfix(void) {
    Node *e = parse_primary();
    while (accept_sym("[")) {
        Node *nd = node_new(N_INDEX);
        nd->a = e;
        nd->b = parse_expr();
        expect_sym("]");
        e = nd;
    }
    return e;
}
static Node *parse_unary(void) {
    if (is_sym("-") || is_sym("!")) {
        Node *nd = node_new(N_UNOP);
        nd->text = xstrdup(advance()->text);
        nd->a = parse_unary();
        return nd;
    }
    return parse_postfix();
}
static Node *parse_bin_level(Node *(*sub)(void), const char **ops, int nops) {
    Node *left = sub();
    for (;;) {
        int found = 0;
        for (int i = 0; i < nops; i++) if (is_sym(ops[i])) found = 1;
        if (!found) return left;
        Node *nd = node_new(N_BINOP);
        nd->text = xstrdup(advance()->text);
        nd->a = left;
        nd->b = sub();
        left = nd;
    }
}
static Node *parse_mul(void) {
    const char *ops[] = { "*", "/", "%" };
    return parse_bin_level(parse_unary, ops, 3);
}
static Node *parse_add(void) {
    const char *ops[] = { "+", "-" };
    return parse_bin_level(parse_mul, ops, 2);
}
static Node *parse_cmp(void) {
    const char *ops[] = { "<", "<=", ">", ">=" };
    return parse_bin_level(parse_add, ops, 4);
}
static Node *parse_eq(void) {
    const char *ops[] = { "==", "!=" };
    return parse_bin_level(parse_cmp, ops, 2);
}
static Node *parse_and(void) {
    const char *ops[] = { "&&" };
    return parse_bin_level(parse_eq, ops, 1);
}
static Node *parse_expr(void) {
    const char *ops[] = { "||" };
    return parse_bin_level(parse_and, ops, 1);
}

static Node *parse_stmt(void) {
    if (accept_kw("let")) {
        Node *nd = node_new(N_LET);
        nd->text = expect_ident();
        expect_sym(":");
        nd->val = parse_type();
        if (accept_sym("=")) nd->a = parse_expr();
        expect_sym(";");
        return nd;
    }
    if (accept_kw("if")) {
        Node *nd = node_new(N_IF);
        expect_sym("(");
        nd->a = parse_expr();
        expect_sym(")");
        nd->b = parse_block();
        if (accept_kw("else")) nd->c = parse_block();
        return nd;
    }
    if (accept_kw("while")) {
        Node *nd = node_new(N_WHILE);
        expect_sym("(");
        nd->a = parse_expr();
        expect_sym(")");
        nd->b = parse_block();
        return nd;
    }
    if (accept_kw("return")) {
        Node *nd = node_new(N_RETURN);
        if (!is_sym(";")) nd->a = parse_expr();
        expect_sym(";");
        return nd;
    }
    if (is_sym("{")) return parse_block();
    Node *e = parse_expr();
    if (accept_sym("=")) {
        Node *nd;
        if (e->kind == N_VAR) {
            nd = node_new(N_ASSIGN);
            nd->text = e->text;
            nd->a = parse_expr();
        } else if (e->kind == N_INDEX) {
            nd = node_new(N_INDEX_ASSIGN);
            nd->a = e->a; nd->b = e->b;
            nd->c = parse_expr();
        } else die("invalid assignment target", NULL);
        expect_sym(";");
        return nd;
    }
    expect_sym(";");
    Node *nd = node_new(N_EXPR_STMT);
    nd->a = e;
    return nd;
}

static Node *parse_block(void) {
    expect_sym("{");
    Node *nd = node_new(N_BLOCK);
    Node **tail = &nd->a;
    while (!is_sym("}")) {
        if (peek()->kind == T_EOF) die("unterminated block", NULL);
        *tail = parse_stmt();
        tail = &(*tail)->next;
    }
    expect_sym("}");
    return nd;
}

static Node *globals_list, *functions_list;

static void parse_program(void) {
    Node **gtail = &globals_list, **ftail = &functions_list;
    while (peek()->kind != T_EOF) {
        if (accept_kw("fn")) {
            Node *nd = node_new(N_FN);
            nd->text = expect_ident();
            expect_sym("(");
            Node **ptail = &nd->a;
            if (!is_sym(")")) {
                for (;;) {
                    Node *p = node_new(N_PARAM);
                    p->text = expect_ident();
                    expect_sym(":");
                    p->val = parse_type();
                    *ptail = p;
                    ptail = &p->next;
                    if (!accept_sym(",")) break;
                }
            }
            expect_sym(")");
            nd->val = 0;
            if (accept_sym("->")) nd->val = parse_type();
            nd->b = parse_block();
            *ftail = nd;
            ftail = &nd->next;
        } else if (is_kw("let")) {
            *gtail = parse_stmt();
            gtail = &(*gtail)->next;
        } else die("expected fn or let at top level, got", peek()->text);
    }
}

/* ---------------- code generation (x86-64, GAS) ---------------- */
static FILE *out;
static int label_counter;
static int push_depth;

typedef struct { const char *name; int type; int slot; } Var;
static Var *locals; static int nlocals, localcap;
static Var *globals_tab; static int nglobals, globalcap;

static char **literals; static int nliterals, litcap;
static int literal_index(const char *s) {
    for (int i = 0; i < nliterals; i++)
        if (!strcmp(literals[i], s)) return i;
    if (nliterals >= litcap) {
        litcap = litcap ? litcap * 2 : 64;
        literals = xrealloc(literals, litcap * sizeof(char *));
    }
    literals[nliterals] = xstrdup(s);
    return nliterals++;
}

static void emit(const char *fmt, ...) {
    va_list ap;
    va_start(ap, fmt);
    vfprintf(out, fmt, ap);
    va_end(ap);
    fputc('\n', out);
}
static void emit_push(const char *reg) { emit("\tpush %%%s", reg); push_depth++; }
static void emit_pop(const char *reg) { emit("\tpop %%%s", reg); push_depth--; }
static void emit_call(const char *sym) {
    if (push_depth % 2 == 1) {
        emit("\tsub $8, %%rsp");
        emit("\tcall %s", sym);
        emit("\tadd $8, %%rsp");
    } else emit("\tcall %s", sym);
}

static Var *find_var(Var *tab, int n, const char *name) {
    for (int i = 0; i < n; i++)
        if (!strcmp(tab[i].name, name)) return &tab[i];
    return NULL;
}
static Node *find_fn(const char *name) {
    for (Node *f = functions_list; f; f = f->next)
        if (!strcmp(f->text, name)) return f;
    return NULL;
}
static const char *fn_symbol(const char *name, char *buf, size_t n) {
    if (!strcmp(name, "main")) return "paw_main";
    snprintf(buf, n, "paw_fn_%s", name);
    return buf;
}

// Each parameter has one code. i = int, s = string, p = printable scalar,
// l = string or array, a = array, e = its element, n = int[] or bool[].
// A return type of -1 means the first argument's element type.
typedef struct { const char *name, *params; int result; const char *symbol; } Builtin;
static const Builtin builtins[] = {
    { "print", "p", 0, "paw_print_int" },
    { "say", "s", 0, "paw_say" },
    { "task", "s", 0, "paw_task" },
    { "spawn", "s", 0, "paw_spawn" },
    { "write_stdout", "s", 0, "paw_write_stdout" },
    { "write_stderr", "s", 0, "paw_write_stderr" },
    { "len", "l", 1, "paw_array_len" },
    { "char_at", "si", 1, "paw_char_at" },
    { "substr", "sii", 2, "paw_substr" },
    { "chr", "i", 2, "paw_chr" },
    { "int_to_str", "i", 2, "paw_int_to_str" },
    { "read_file", "s", 2, "paw_read_file" },
    { "write_file", "ss", 1, "paw_write_file" },
    { "push", "ae", 0, "paw_array_push" },
    { "pop", "a", -1, "paw_array_pop" },
    { "remove", "ai", -1, "paw_array_remove" },
    { "insert", "aie", 0, "paw_array_insert" },
    { "reverse", "a", 0, "paw_array_reverse" },
    { "sort", "n", 0, "paw_array_sort" },
    { "contains", "ae", 3, "paw_array_contains" },
    { "index_of", "ae", 1, "paw_array_index_of" },
    { "count", "ae", 1, "paw_array_count" },
    { "sum", "n", 1, "paw_array_sum" },
    { "avg", "n", 1, "paw_array_avg" },
    { "median", "n", 1, "paw_array_median" },
    { "product", "n", 1, "paw_array_product" },
    { "min", "n", 1, "paw_array_min" },
    { "max", "n", 1, "paw_array_max" },
    { "range", "n", 1, "paw_array_range" },
    { "mode", "n", 1, "paw_array_mode" },
    { "unique", "n", 1, "paw_array_unique" },
    { "variance", "n", 1, "paw_array_variance" },
    { "stddev", "n", 1, "paw_array_stddev" },
    { "rms", "n", 1, "paw_array_rms" },
    { "sumsq", "n", 1, "paw_array_sumsq" },
    { "sumabs", "n", 1, "paw_array_sumabs" },
    { "meanabs", "n", 1, "paw_array_meanabs" },
    { "maxabs", "n", 1, "paw_array_maxabs" },
    { "minabs", "n", 1, "paw_array_minabs" },
    { "argmin", "n", 1, "paw_array_argmin" },
    { "argmax", "n", 1, "paw_array_argmax" },
    { "argmaxabs", "n", 1, "paw_array_argmaxabs" },
    { "argminabs", "n", 1, "paw_array_argminabs" },
    { "medianabs", "n", 1, "paw_array_medianabs" },
    { "modeabs", "n", 1, "paw_array_modeabs" },
    { "rangeabs", "n", 1, "paw_array_rangeabs" },
    { "productabs", "n", 1, "paw_array_productabs" },
    { "uniqueabs", "n", 1, "paw_array_uniqueabs" },
    { "countabs", "ni", 1, "paw_array_countabs" },
    { "countgt", "ni", 1, "paw_array_countgt" },
    { "countlt", "ni", 1, "paw_array_countlt" },
    { "counteq", "ni", 1, "paw_array_counteq" },
    { "containsabs", "ni", 3, "paw_array_containsabs" },
    { "indexofabs", "ni", 1, "paw_array_indexofabs" },
    { "lastindexofabs", "ni", 1, "paw_array_lastindexofabs" },
    { "varianceabs", "n", 1, "paw_array_varianceabs" },
    { "stddevabs", "n", 1, "paw_array_stddevabs" },
    { "rmsabs", "n", 1, "paw_array_rmsabs" },
    { "sumsqabs", "n", 1, "paw_array_sumsqabs" },
    { "midrangeabs", "n", 1, "paw_array_midrangeabs" },
    { "meandevabs", "n", 1, "paw_array_meandevabs" },
    { "madabs", "n", 1, "paw_array_madabs" },
    { "arg_count", "", 1, "paw_arg_count" },
    { "arg", "i", 2, "paw_arg" },
    { "read_line", "", 2, "paw_read_line" },
    { "read_bytes", "i", 2, "paw_read_bytes" },
    { "stdin_eof", "", 3, "paw_stdin_eof" },
    { "str_to_int", "s", 1, "paw_str_to_int" },
    { "exit", "i", 0, "paw_exit" },
    { "exec", "s", 1, "paw_exec" },
    { "getenv", "s", 2, "paw_getenv" },
};
static const Builtin *find_builtin(const char *name) {
    for (size_t i = 0; i < sizeof builtins / sizeof builtins[0]; i++)
        if (!strcmp(name, builtins[i].name)) return &builtins[i];
    return NULL;
}

static int expr_type(Node *e) {
    switch (e->kind) {
    case N_INT: return 1;
    case N_STRING: return 2;
    case N_BOOL: return 3;
    case N_VAR: {
        Var *v = find_var(locals, nlocals, e->text);
        if (!v) v = find_var(globals_tab, nglobals, e->text);
        return v ? v->type : 1;
    }
    case N_INDEX: {
        int bt = expr_type(e->a);
        if (bt == 2) return 1;
        if (bt > 10) return bt - 10;
        return 1;
    }
    case N_ARRAY:
        if (e->val > 10) return (int)e->val;
        return e->a ? expr_type(e->a) + 10 : 11;
    case N_UNOP:
        return !strcmp(e->text, "!") ? 3 : 1;
    case N_BINOP:
        if (!strcmp(e->text, "+") &&
            (expr_type(e->a) == 2 || expr_type(e->b) == 2)) return 2;
        if (!strcmp(e->text, "==") || !strcmp(e->text, "!=") ||
            !strcmp(e->text, "<") || !strcmp(e->text, "<=") ||
            !strcmp(e->text, ">") || !strcmp(e->text, ">=") ||
            !strcmp(e->text, "&&") || !strcmp(e->text, "||")) return 3;
        return 1;
    case N_CALL: {
        const char *n = e->text;
        const Builtin *b = find_builtin(n);
        if (b) {
            if (b->result >= 0) return b->result;
            return (e->a && expr_type(e->a) > 10) ? expr_type(e->a) - 10 : 1;
        }
        Node *f = find_fn(n);
        return f ? (int)f->val : 1;
    }
    default: return 1;
    }
}

static void gen_expr(Node *e);
static void gen_stmt(Node *s);

static int count_args(Node *args) {
    int n = 0;
    for (Node *a = args; a; a = a->next) n++;
    return n;
}
/* Evaluate args right-to-left, then pop into argument registers. */
static void gen_args(Node *args) {
    int n = count_args(args);
    if (n > 6) die("too many arguments (max 6)", NULL);
    Node *arr[6];
    int i = 0;
    for (Node *a = args; a; a = a->next) arr[i++] = a;
    for (int j = n - 1; j >= 0; j--) {
        gen_expr(arr[j]);
        emit_push("rax");
    }
    const char *regs[] = { "rdi", "rsi", "rdx", "rcx", "r8", "r9" };
    for (int j = 0; j < n; j++) emit_pop(regs[j]);
}

static void require_type(Node *e, int expected, const char *context) {
    if (e->kind == N_ARRAY && expected > 10) e->val = expected;
    if (!expected || expr_type(e) != expected) die("type mismatch in", context);
}
static void check_builtin_arg(Node *a, char code, int first, const char *name) {
    int t = expr_type(a);
    if (code == 'e') { require_type(a, first - 10, name); return; }
    if ((code == 'i' && t == 1) || (code == 's' && t == 2) ||
        (code == 'p' && t >= 1 && t <= 3) ||
        (code == 'l' && (t == 2 || t > 10)) ||
        (code == 'a' && t > 10) ||
        (code == 'n' && (t == 11 || t == 13))) return;
    die("type mismatch in", name);
}
static void gen_call(Node *e) {
    const char *n = e->text;
    const Builtin *b = find_builtin(n);
    char symbuf[512];
    const char *sym;
    Node *a = e->a;
    if (b) {
        int first = a ? expr_type(a) : 0;
        const char *param = b->params;
        for (; *param && a; param++, a = a->next)
            check_builtin_arg(a, *param, first, n);
        if (*param || a) die("wrong argument count for", n);
        sym = b->symbol;
        if (!strcmp(n, "print") && first == 2) sym = "paw_print_string";
        if (!strcmp(n, "print") && first == 3) sym = "paw_print_bool";
        if (!strcmp(n, "len") && first == 2) sym = "paw_str_len";
        if (first == 12 && (!strcmp(n, "contains") ||
                            !strcmp(n, "index_of") || !strcmp(n, "count"))) {
            snprintf(symbuf, sizeof symbuf, "%s_str", sym);
            sym = symbuf;
        }
    } else {
        Node *f = find_fn(n);
        if (!f) die("unknown function", n);
        Node *param = f->a;
        for (; param && a; param = param->next, a = a->next)
            require_type(a, (int)param->val, n);
        if (param || a) die("wrong argument count for", n);
        sym = fn_symbol(n, symbuf, sizeof symbuf);
    }
    gen_args(e->a);
    emit_call(sym);
}

static void gen_expr(Node *e) {
    switch (e->kind) {
    case N_INT: emit("\tmov $%ld, %%rax", e->val); break;
    case N_BOOL: emit("\tmov $%ld, %%rax", e->val); break;
    case N_STRING:
        emit("\tlea .Lpaw_str_%d(%%rip), %%rax", literal_index(e->text));
        break;
    case N_VAR: {
        Var *v = find_var(locals, nlocals, e->text);
        if (v) emit("\tmov %d(%%rbp), %%rax", -(v->slot + 1) * 8);
        else if (find_var(globals_tab, nglobals, e->text))
            emit("\tmov paw_g_%s(%%rip), %%rax", e->text);
        else die("unknown variable", e->text);
        break;
    }
    case N_ARRAY: {
        emit_call("paw_array_new");
        if (e->a) {
            emit_push("rax");
            int element = expr_type(e) - 10;
            for (Node *el = e->a; el; el = el->next) {
                require_type(el, element, "array literal");
                gen_expr(el);
                emit("\tmov %%rax, %%rsi");
                emit_pop("rdi");
                emit_push("rdi");
                emit_call("paw_array_push");
            }
            emit_pop("rax");
        }
        break;
    }
    case N_INDEX: {
        int bt = expr_type(e->a);
        if (bt != 2 && bt <= 10) die("expected array or string for indexing", NULL);
        require_type(e->b, 1, "index");
        gen_expr(e->a);
        emit_push("rax");
        gen_expr(e->b);
        emit("\tmov %%rax, %%rsi");
        emit_pop("rdi");
        emit_call(bt == 2 ? "paw_char_at" : "paw_array_get");
        break;
    }
    case N_CALL: gen_call(e); break;
    case N_UNOP:
        require_type(e->a, expr_type(e), e->text);
        gen_expr(e->a);
        if (!strcmp(e->text, "-")) emit("\tneg %%rax");
        else {
            emit("\tcmp $0, %%rax");
            emit("\tsete %%al");
            emit("\tmovzbq %%al, %%rax");
        }
        break;
    case N_BINOP: {
        const char *op = e->text;
        int left = expr_type(e->a);
        if (!strcmp(op, "&&") || !strcmp(op, "||")) left = 3;
        else if (strcmp(op, "==") && strcmp(op, "!=") &&
                 (strcmp(op, "+") || left != 2)) left = 1;
        require_type(e->a, left, op);
        require_type(e->b, left, op);
        if (!strcmp(op, "&&") || !strcmp(op, "||")) {
            int l1 = label_counter++, l2 = label_counter++;
            gen_expr(e->a);
            emit("\tcmp $0, %%rax");
            emit("\t%s .Lpaw_L%d", !strcmp(op, "&&") ? "je" : "jne", l1);
            gen_expr(e->b);
            emit("\tcmp $0, %%rax");
            emit("\tsetne %%al");
            emit("\tmovzbq %%al, %%rax");
            emit("\tjmp .Lpaw_L%d", l2);
            emit(".Lpaw_L%d:", l1);
            emit("\tmov $%d, %%rax", !strcmp(op, "&&") ? 0 : 1);
            emit(".Lpaw_L%d:", l2);
            break;
        }
        int string_op = left == 2;
        gen_expr(e->a);
        emit_push("rax");
        gen_expr(e->b);
        emit("\tmov %%rax, %%rcx");
        emit_pop("rax");
        if (!strcmp(op, "+") && string_op) {
            emit("\tmov %%rax, %%rdi");
            emit("\tmov %%rcx, %%rsi");
            emit_call("paw_str_concat");
        } else if ((!strcmp(op, "==") || !strcmp(op, "!=")) && string_op) {
            emit("\tmov %%rax, %%rdi");
            emit("\tmov %%rcx, %%rsi");
            emit_call("paw_str_eq");
            if (!strcmp(op, "!=")) emit("\txor $1, %%rax");
        } else if (!strcmp(op, "+")) emit("\tadd %%rcx, %%rax");
        else if (!strcmp(op, "-")) emit("\tsub %%rcx, %%rax");
        else if (!strcmp(op, "*")) emit("\timul %%rcx, %%rax");
        else if (!strcmp(op, "/")) { emit("\tcqo"); emit("\tidiv %%rcx"); }
        else if (!strcmp(op, "%")) {
            emit("\tcqo"); emit("\tidiv %%rcx"); emit("\tmov %%rdx, %%rax");
        } else {
            const char *cc = !strcmp(op, "==") ? "sete" :
                             !strcmp(op, "!=") ? "setne" :
                             !strcmp(op, "<") ? "setl" :
                             !strcmp(op, "<=") ? "setle" :
                             !strcmp(op, ">") ? "setg" : "setge";
            emit("\tcmp %%rcx, %%rax");
            emit("\t%s %%al", cc);
            emit("\tmovzbq %%al, %%rax");
        }
        break;
    }
    default: die("cannot generate expression", NULL);
    }
}

static void store_var(const char *name) {
    Var *v = find_var(locals, nlocals, name);
    if (v) emit("\tmov %%rax, %d(%%rbp)", -(v->slot + 1) * 8);
    else if (find_var(globals_tab, nglobals, name))
        emit("\tmov %%rax, paw_g_%s(%%rip)", name);
    else die("unknown variable", name);
}

static void add_local(const char *name, int type);
static int return_type;
static void gen_stmt(Node *s) {
    if (s->kind == N_IF || s->kind == N_WHILE) require_type(s->a, 3, "condition");
    switch (s->kind) {
    case N_BLOCK: {
        int base = nlocals;
        for (Node *st = s->a; st; st = st->next) gen_stmt(st);
        nlocals = base;
        break;
    }
    case N_LET:
        if (s->a) {
            require_type(s->a, (int)s->val, s->text);
            gen_expr(s->a);
        } else emit("\txor %%eax, %%eax");
        add_local(s->text, (int)s->val);
        store_var(s->text);
        break;
    case N_ASSIGN: {
        Var *v = find_var(locals, nlocals, s->text);
        if (!v) v = find_var(globals_tab, nglobals, s->text);
        if (!v) die("unknown variable", s->text);
        require_type(s->a, v->type, s->text);
        gen_expr(s->a);
        store_var(s->text);
        break;
    }
    case N_INDEX_ASSIGN:
        if (expr_type(s->a) <= 10) die("indexed assignment requires an array", NULL);
        require_type(s->b, 1, "index");
        require_type(s->c, expr_type(s->a) - 10, "array assignment");
        gen_expr(s->a);
        emit_push("rax");
        gen_expr(s->b);
        emit_push("rax");
        gen_expr(s->c);
        emit("\tmov %%rax, %%rdx");
        emit_pop("rsi");
        emit_pop("rdi");
        emit_call("paw_array_set");
        break;
    case N_IF: {
        int lelse = label_counter++, lend = label_counter++;
        gen_expr(s->a);
        emit("\tcmp $0, %%rax");
        emit("\tje .Lpaw_L%d", s->c ? lelse : lend);
        gen_stmt(s->b);
        if (s->c) {
            emit("\tjmp .Lpaw_L%d", lend);
            emit(".Lpaw_L%d:", lelse);
            gen_stmt(s->c);
        }
        emit(".Lpaw_L%d:", lend);
        break;
    }
    case N_WHILE: {
        int lstart = label_counter++, lend = label_counter++;
        emit(".Lpaw_L%d:", lstart);
        gen_expr(s->a);
        emit("\tcmp $0, %%rax");
        emit("\tje .Lpaw_L%d", lend);
        gen_stmt(s->b);
        emit("\tjmp .Lpaw_L%d", lstart);
        emit(".Lpaw_L%d:", lend);
        break;
    }
    case N_RETURN:
        if (!s->a && return_type != 0) die("missing return value", NULL);
        if (s->a) {
            require_type(s->a, return_type, "return");
            gen_expr(s->a);
        } else emit("\txor %%eax, %%eax");
        emit("\tleave");
        emit("\tret");
        break;
    case N_EXPR_STMT:
        gen_expr(s->a);
        break;
    default: die("cannot generate statement", NULL);
    }
}

static void add_local(const char *name, int type) {
    if (!type) die("void variable", name);
    if (find_var(locals, nlocals, name)) die("duplicate local", name);
    if (nlocals >= localcap) {
        localcap = localcap ? localcap * 2 : 64;
        locals = xrealloc(locals, localcap * sizeof(Var));
    }
    locals[nlocals].name = name;
    locals[nlocals].type = type;
    locals[nlocals].slot = nlocals;
    nlocals++;
}
/* Stack slots can be reused after leaving a block. */
static int block_slots(Node *block) {
    int slots = 0, peak = 0;
    for (Node *s = block->a; s; s = s->next) {
        if (s->kind == N_LET) slots++;
        int needed = slots;
        if (s->kind == N_BLOCK) needed += block_slots(s);
        if (s->kind == N_IF || s->kind == N_WHILE) {
            needed += block_slots(s->b);
            if (s->c) {
                int other = slots + block_slots(s->c);
                if (other > needed) needed = other;
            }
        }
        if (needed > peak) peak = needed;
    }
    return peak;
}

static void gen_function(Node *f) {
    nlocals = 0;
    int nparams = 0;
    for (Node *p = f->a; p; p = p->next) {
        add_local(p->text, (int)p->val);
        nparams++;
    }
    if (nparams > 6) die("too many parameters (max 6)", f->text);
    return_type = (int)f->val;
    int frame = ((nparams + block_slots(f->b)) * 8 + 15) / 16 * 16;
    char symbuf[512];
    const char *sym = fn_symbol(f->text, symbuf, sizeof symbuf);
    emit("\t.globl %s", sym);
    emit("%s:", sym);
    emit("\tpush %%rbp");
    emit("\tmov %%rsp, %%rbp");
    if (frame) emit("\tsub $%d, %%rsp", frame);
    const char *regs[] = { "rdi", "rsi", "rdx", "rcx", "r8", "r9" };
    for (int i = 0; i < nparams; i++)
        emit("\tmov %%%s, %d(%%rbp)", regs[i], -(i + 1) * 8);
    push_depth = 0;
    gen_stmt(f->b);
    emit("\txor %%eax, %%eax");
    emit("\tleave");
    emit("\tret");
}

static void gen_program(void) {
    for (Node *f = functions_list; f; f = f->next)
        if (find_fn(f->text) != f || find_builtin(f->text))
            die("duplicate or reserved function", f->text);
    for (Node *g = globals_list; g; g = g->next) {
        if (find_var(globals_tab, nglobals, g->text)) die("duplicate global", g->text);
        if (!g->val) die("void variable", g->text);
        if (nglobals >= globalcap) {
            globalcap = globalcap ? globalcap * 2 : 64;
            globals_tab = xrealloc(globals_tab, globalcap * sizeof(Var));
        }
        globals_tab[nglobals].name = g->text;
        globals_tab[nglobals].type = (int)g->val;
        globals_tab[nglobals].slot = nglobals;
        nglobals++;
    }
    Node *entry = find_fn("main");
    if (!entry) die("no main function", NULL);
    if (entry->a || entry->val > 1)
        die("main must take no parameters and return int or void", NULL);
    emit("\t.text");
    for (Node *f = functions_list; f; f = f->next) gen_function(f);
    emit("\t.data");
    for (Node *g = globals_list; g; g = g->next) {
        emit("paw_g_%s:", g->text);
        if (g->a) require_type(g->a, (int)g->val, g->text);
        if (!g->a) emit("\t.quad 0");
        else if (g->a->kind == N_INT || g->a->kind == N_BOOL)
            emit("\t.quad %ld", g->a->val);
        else if (g->a->kind == N_UNOP && !strcmp(g->a->text, "-") && g->a->a->kind == N_INT)
            emit("\t.quad %ld", (long)(0UL - (unsigned long)g->a->a->val));
        else if (g->a->kind == N_UNOP && !strcmp(g->a->text, "!") && g->a->a->kind == N_BOOL)
            emit("\t.quad %d", !g->a->a->val);
        else if (g->a->kind == N_STRING)
            emit("\t.quad .Lpaw_str_%d", literal_index(g->a->text));
        else die("global initializer must be a constant", g->text);
    }
    emit("\t.section .rodata");
    for (int i = 0; i < nliterals; i++) {
        fprintf(out, ".Lpaw_str_%d:\n\t.string \"", i);
        for (const char *s = literals[i]; *s; s++) {
            unsigned char c = *s;
            if (c == '"') fputs("\\\"", out);
            else if (c == '\\') fputs("\\\\", out);
            else if (c == '\n') fputs("\\n", out);
            else if (c == '\t') fputs("\\t", out);
            else if (c == '\r') fputs("\\r", out);
            else if (c < 32 || c >= 127) fprintf(out, "\\%03o", c);
            else fputc(c, out);
        }
        fputs("\"\n", out);
    }
    emit("\t.section .note.GNU-stack,\"\",@progbits");
}

static char *read_all(const char *path) {
    FILE *f = fopen(path, "rb");
    if (!f) die("cannot open input", path);
    if (fseek(f, 0, SEEK_END)) die("cannot seek in input", path);
    long n = ftell(f);
    if (n < 0 || n >= INT_MAX || fseek(f, 0, SEEK_SET)) die("cannot read input", path);
    char *buf = xrealloc(NULL, (size_t)n + 1);
    if (n > 0 && fread(buf, 1, n, f) != (size_t)n) die("cannot read input", path);
    buf[n] = 0;
    fclose(f);
    return buf;
}

int main(int argc, char **argv) {
    const char *input = NULL, *output = NULL;
    for (int i = 1; i < argc; i++) {
        if (argc == 2 && (!strcmp(argv[i], "--help") || !strcmp(argv[i], "-h"))) {
            printf("pawc - PawLang compiler (bootstrap, C)\n"
                   "usage: pawc <input.paw> [-o output.s]\n");
            return 0;
        }
        if (argc == 2 && !strcmp(argv[i], "--version")) {
            printf("pawc 0.2.0\n");
            return 0;
        }
        if (!strcmp(argv[i], "-o")) {
            if (output || ++i == argc || !argv[i][0] || !strcmp(argv[i], "-o"))
                die("expected one output path after -o", NULL);
            output = argv[i];
        } else {
            if (!argv[i][0] || argv[i][0] == '-') die("unknown option", argv[i]);
            if (input) die("multiple inputs", NULL);
            input = argv[i];
        }
    }
    if (!input) die("usage: pawc <input.paw> [-o output.s]", NULL);
    if (output && !strcmp(input, output)) die("input and output must differ", NULL);
    char *src = read_all(input);
    lex(src);
    parse_program();
    /* Don't truncate an existing output or emit partial assembly on errors. */
    char *asm_text = NULL;
    size_t size = 0;
    out = open_memstream(&asm_text, &size);
    if (!out) die("cannot buffer assembly", NULL);
    gen_program();
    if (ferror(out) || fclose(out)) die("cannot generate assembly", NULL);
    FILE *dest = output ? fopen(output, "wb") : stdout;
    if (!dest) die("cannot open output", output);
    if (fwrite(asm_text, 1, size, dest) != size || fclose(dest))
        die("cannot write output", output);
    free(asm_text);
    return 0;
}
