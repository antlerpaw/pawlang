#!/usr/bin/env python3
"""Drive paw-lsp over stdio with real LSP framing and check replies."""
import json
import subprocess
import sys

proc = subprocess.Popen([sys.argv[1]], stdin=subprocess.PIPE,
                        stdout=subprocess.PIPE)


def send(obj, header=b"Content-Length"):
    body = json.dumps(obj).encode()
    proc.stdin.write(b"Content-Type: application/vscode-jsonrpc; charset=utf-8\r\n"
                     + header + b": %d\r\n\r\n" % len(body) + body)
    proc.stdin.flush()


def recv():
    length = None
    while True:
        line = proc.stdout.readline()
        if not line:
            raise AssertionError("server closed stdout")
        line = line.strip()
        if not line:
            break
        if line.lower().startswith(b"content-length:"):
            length = int(line.split(b":", 1)[1])
    return json.loads(proc.stdout.read(length))


send({"jsonrpc": "2.0", "id": 1, "method": "initialize",
      "params": {"capabilities": {}}}, header=b"cOnTeNt-LeNgTh")
r = recv()
assert r["id"] == 1, r
caps = r["result"]["capabilities"]
assert caps["hoverProvider"] and caps["definitionProvider"], caps
assert r["result"]["serverInfo"]["name"] == "paw-lsp", r

send({"jsonrpc": "2.0", "method": "initialized", "params": {}},
     header=b"content-length")

doc = ("fn fib(n: int) -> int {\n"
       "    return fib(n);\n"
       "}\n"
       "fn main() -> int {\n"
       "    let x: banana = 1;\n"
       "    print(fib(3));\n"
       "    return 0;\n"
       "}\n")
uri = "file:///tmp/test.paw"
send({"jsonrpc": "2.0", "method": "textDocument/didOpen",
      "params": {"textDocument": {"uri": uri, "languageId": "paw",
                                  "version": 1, "text": doc}}})
r = recv()
assert r["method"] == "textDocument/publishDiagnostics", r
diags = r["params"]["diagnostics"]
assert len(diags) == 1, diags
assert "unknown type 'banana'" in diags[0]["message"], diags
assert diags[0]["range"]["start"] == {"line": 4, "character": 11}, diags

# hover over print (line 5)
send({"jsonrpc": "2.0", "id": 2, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 5, "character": 5}}})
r = recv()
assert "print(x)" in r["result"]["contents"]["value"], r

# definition of fib call (line 5, inside "fib")
send({"jsonrpc": "2.0", "id": 3, "method": "textDocument/definition",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 5, "character": 11}}})
r = recv()
assert r["result"]["uri"] == uri, r
assert r["result"]["range"]["start"] == {"line": 0, "character": 3}, r

# LSP character positions count UTF-16 units, not UTF-8 bytes. Exercise a
# supplementary code point and a multibyte BMP character before the symbol.
unicode_doc = ("fn fib(n: int) -> int { return n; }\n"
               "fn main() -> int { let s: string = \"🐾é\"; print(fib(1)); return 0; }\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 20},
                 "contentChanges": [{"text": unicode_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
fib_col = len('fn main() -> int { let s: string = "') + 3 + len('"; print(')
send({"jsonrpc": "2.0", "id": 20, "method": "textDocument/definition",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 1, "character": fib_col}}})
r = recv()
assert r["result"]["range"]["start"] == {"line": 0, "character": 3}, r

# completion includes builtins and document functions
send({"jsonrpc": "2.0", "id": 4, "method": "textDocument/completion",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 6, "character": 4}}})
r = recv()
labels = [i["label"] for i in r["result"]]
for want in ("fn", "say", "spawn", "write_stderr", "read_line", "mode", "unique", "variance", "stddev", "rms", "sumsq", "sumabs", "meanabs", "maxabs", "minabs", "argmin", "argmax", "argmaxabs", "argminabs", "medianabs", "modeabs", "rangeabs", "productabs", "uniqueabs", "countabs", "containsabs", "indexofabs", "lastindexofabs", "varianceabs", "stddevabs", "rmsabs", "sumsqabs", "midrangeabs", "meandevabs", "madabs", "fib", "main"):
    assert want in labels, (want, labels)

# didChange to a clean doc clears diagnostics
clean = doc.replace("banana", "int")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 2},
                 "contentChanges": [{"text": clean}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r

# hover over mode builtin, completion already checked above
mode_doc = ("fn main() -> int {\n"
            "    let xs: int[] = [1, 1, 2];\n"
            "    print(mode(xs));\n"
            "    return 0;\n"
            "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 3},
                 "contentChanges": [{"text": mode_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 10, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "mode(arr) -> int" in r["result"]["contents"]["value"], r
assert "tie smallest" in r["result"]["contents"]["value"], r

# hover over unique builtin, completion already checked above
unique_doc = ("fn main() -> int {\n"
              "    let xs: int[] = [1, 1, 2];\n"
              "    print(unique(xs));\n"
              "    return 0;\n"
              "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 4},
                 "contentChanges": [{"text": unique_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 11, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "unique(arr) -> int" in r["result"]["contents"]["value"], r
assert "distinct" in r["result"]["contents"]["value"], r

# hover over variance builtin, completion already checked above
variance_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [2, 4, 4, 4, 5, 5, 7, 9];\n"
                "    print(variance(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 5},
                 "contentChanges": [{"text": variance_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 12, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "variance(arr) -> int" in r["result"]["contents"]["value"], r
assert "population variance" in r["result"]["contents"]["value"], r

# hover over stddev builtin, completion already checked above
stddev_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [2, 4, 4, 4, 5, 5, 7, 9];\n"
                "    print(stddev(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 6},
                 "contentChanges": [{"text": stddev_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 13, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "stddev(arr) -> int" in r["result"]["contents"]["value"], r
assert "standard deviation" in r["result"]["contents"]["value"], r

# hover over rms builtin, completion already checked above
rms_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [2, 4, 4, 4, 5, 5, 7, 9];\n"
                "    print(rms(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 7},
                 "contentChanges": [{"text": rms_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 14, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "rms(arr) -> int" in r["result"]["contents"]["value"], r
assert "root mean square" in r["result"]["contents"]["value"], r

# hover over sumsq builtin, completion already checked above
sumsq_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [2, 4, 4, 4, 5, 5, 7, 9];\n"
                "    print(sumsq(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 8},
                 "contentChanges": [{"text": sumsq_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 15, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "sumsq(arr) -> int" in r["result"]["contents"]["value"], r
assert "sum of squares" in r["result"]["contents"]["value"], r

# hover over sumabs builtin, completion already checked above
sumabs_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [2, 4, 4, 4, 5, 5, 7, 9];\n"
                "    print(sumabs(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 9},
                 "contentChanges": [{"text": sumabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 16, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "sumabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "sum of absolute values" in r["result"]["contents"]["value"], r

# hover over meanabs builtin, completion already checked above
meanabs_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [2, 4, 4, 4, 5, 5, 7, 9];\n"
                "    print(meanabs(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 10},
                 "contentChanges": [{"text": meanabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 17, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "meanabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "mean of absolute values" in r["result"]["contents"]["value"], r

# hover over maxabs builtin, completion already checked above
maxabs_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [2, 4, 4, 4, 5, 5, 7, 9];\n"
                "    print(maxabs(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 11},
                 "contentChanges": [{"text": maxabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 18, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "maxabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "maximum absolute value" in r["result"]["contents"]["value"], r

# hover over minabs builtin, completion already checked above
minabs_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [2, 4, 4, 4, 5, 5, 7, 9];\n"
                "    print(minabs(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 12},
                 "contentChanges": [{"text": minabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 19, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "minabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "minimum absolute value" in r["result"]["contents"]["value"], r

# hover over argmin builtin, completion already checked above
argmin_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [5, 2, 8, 2];\n"
                "    print(argmin(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 13},
                 "contentChanges": [{"text": argmin_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 20, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "argmin(arr) -> int" in r["result"]["contents"]["value"], r
assert "first index of smallest" in r["result"]["contents"]["value"], r

# hover over argmax builtin, completion already checked above
argmax_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [5, 2, 8, 2];\n"
                "    print(argmax(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 14},
                 "contentChanges": [{"text": argmax_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 21, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "argmax(arr) -> int" in r["result"]["contents"]["value"], r
assert "first index of largest" in r["result"]["contents"]["value"], r

# hover over argmaxabs builtin, completion already checked above
argmaxabs_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [5, -9, 8, 2];\n"
                "    print(argmaxabs(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 15},
                 "contentChanges": [{"text": argmaxabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 22, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "argmaxabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "largest absolute value" in r["result"]["contents"]["value"], r

# hover over argminabs builtin, completion already checked above
argminabs_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [5, -9, 8, 2];\n"
                "    print(argminabs(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 16},
                 "contentChanges": [{"text": argminabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 23, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "argminabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "smallest absolute value" in r["result"]["contents"]["value"], r

# hover over medianabs builtin, completion already checked above
medianabs_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [30, -10, 20];\n"
                "    print(medianabs(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 17},
                 "contentChanges": [{"text": medianabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 24, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "medianabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "median of absolute values" in r["result"]["contents"]["value"], r

# hover over modeabs builtin, completion already checked above
modeabs_doc = ("fn main() -> int {\n"
               "    let xs: int[] = [3, -3, 5];\n"
               "    print(modeabs(xs));\n"
               "    return 0;\n"
               "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 18},
                 "contentChanges": [{"text": modeabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 25, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "modeabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "most frequent absolute value" in r["result"]["contents"]["value"], r

# hover over rangeabs builtin, completion already checked above
rangeabs_doc = ("fn main() -> int {\n"
               "    let xs: int[] = [3, -5, 2];\n"
               "    print(rangeabs(xs));\n"
               "    return 0;\n"
               "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 19},
                 "contentChanges": [{"text": rangeabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 26, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "rangeabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "max absolute value minus min absolute value" in r["result"]["contents"]["value"], r

# hover over productabs builtin, completion already checked above
productabs_doc = ("fn main() -> int {\n"
               "    let xs: int[] = [-2, 3];\n"
               "    print(productabs(xs));\n"
               "    return 0;\n"
               "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 20},
                 "contentChanges": [{"text": productabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 27, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "productabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "product of absolute values" in r["result"]["contents"]["value"], r
assert "empty 1" in r["result"]["contents"]["value"], r

# hover over uniqueabs builtin, completion already checked above
uniqueabs_doc = ("fn main() -> int {\n"
               "    let xs: int[] = [-3, 3];\n"
               "    print(uniqueabs(xs));\n"
               "    return 0;\n"
               "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 21},
                 "contentChanges": [{"text": uniqueabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 28, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "uniqueabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "distinct absolute values" in r["result"]["contents"]["value"], r
assert "empty 0" in r["result"]["contents"]["value"], r

# hover over countabs builtin, completion already checked above
countabs_doc = ("fn main() -> int {\n"
               "    let xs: int[] = [-3, 3];\n"
               "    print(countabs(xs, -3));\n"
               "    return 0;\n"
               "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 22},
                 "contentChanges": [{"text": countabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 29, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 11}}})
r = recv()
assert "countabs(arr, value) -> int" in r["result"]["contents"]["value"], r
assert "absolute value equals abs(value)" in r["result"]["contents"]["value"], r
assert "empty 0" in r["result"]["contents"]["value"], r

# hover over containsabs builtin, completion already checked above
containsabs_doc = ("fn main() -> int {\n"
               "    let xs: int[] = [-3, 3];\n"
               "    if (containsabs(xs, -3)) { print(1); }\n"
               "    return 0;\n"
               "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 23},
                 "contentChanges": [{"text": containsabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 30, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 12}}})
r = recv()
assert "containsabs(arr, value) -> bool" in r["result"]["contents"]["value"], r
assert "absolute value equal to abs(value)" in r["result"]["contents"]["value"], r
assert "empty false" in r["result"]["contents"]["value"], r

# hover over indexofabs builtin, completion already checked above
indexofabs_doc = ("fn main() -> int {\n"
               "    let xs: int[] = [-3, 3];\n"
               "    print(indexofabs(xs, -3));\n"
               "    return 0;\n"
               "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 24},
                 "contentChanges": [{"text": indexofabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 31, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 12}}})
r = recv()
assert "indexofabs(arr, value) -> int" in r["result"]["contents"]["value"], r
assert "first index whose element has absolute value equal to abs(value)" in r["result"]["contents"]["value"], r
assert "empty -1" in r["result"]["contents"]["value"], r

# hover over lastindexofabs builtin, completion already checked above
lastindexofabs_doc = ("fn main() -> int {\n"
               "    let xs: int[] = [-3, 3];\n"
               "    print(lastindexofabs(xs, -3));\n"
               "    return 0;\n"
               "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 25},
                 "contentChanges": [{"text": lastindexofabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 32, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 12}}})
r = recv()
assert "lastindexofabs(arr, value) -> int" in r["result"]["contents"]["value"], r
assert "last index whose element has absolute value equal to abs(value)" in r["result"]["contents"]["value"], r
assert "empty -1" in r["result"]["contents"]["value"], r

# hover over varianceabs builtin, completion already checked above
varianceabs_doc = ("fn main() -> int {\n"
               "    let xs: int[] = [-3, 3];\n"
               "    print(varianceabs(xs));\n"
               "    return 0;\n"
               "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 26},
                 "contentChanges": [{"text": varianceabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 33, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 12}}})
r = recv()
assert "varianceabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "population variance of absolute values" in r["result"]["contents"]["value"], r
assert "empty and null panic" in r["result"]["contents"]["value"], r

# hover over stddevabs builtin, completion already checked above
stddevabs_doc = ("fn main() -> int {\n"
               "    let xs: int[] = [-3, 3];\n"
               "    print(stddevabs(xs));\n"
               "    return 0;\n"
               "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 27},
                 "contentChanges": [{"text": stddevabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 34, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 12}}})
r = recv()
assert "stddevabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "population standard deviation of absolute values" in r["result"]["contents"]["value"], r
assert "empty and null panic" in r["result"]["contents"]["value"], r

# hover over rmsabs builtin, completion already checked above
rmsabs_doc = ("fn main() -> int {\n"
               "    let xs: int[] = [-3, 4];\n"
               "    print(rmsabs(xs));\n"
               "    return 0;\n"
               "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 28},
                 "contentChanges": [{"text": rmsabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 35, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 12}}})
r = recv()
assert "rmsabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "root mean square of absolute values" in r["result"]["contents"]["value"], r
assert "empty and null panic" in r["result"]["contents"]["value"], r

# hover over sumsqabs builtin, completion already checked above
sumsqabs_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [-3, 4];\n"
                "    print(sumsqabs(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 29},
                 "contentChanges": [{"text": sumsqabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 36, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 12}}})
r = recv()
assert "sumsqabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "sum of squares of absolute values" in r["result"]["contents"]["value"], r
assert "empty 0, null panic" in r["result"]["contents"]["value"], r


# hover over midrangeabs builtin, completion already checked above
midrangeabs_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [-3, 4];\n"
                "    print(midrangeabs(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 30},
                 "contentChanges": [{"text": midrangeabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 37, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 12}}})
r = recv()
assert "midrangeabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "midrange of absolute values" in r["result"]["contents"]["value"], r
assert "empty and null panic" in r["result"]["contents"]["value"], r


# hover over meandevabs builtin, completion already checked above
meandevabs_doc = ("fn main() -> int {\n"
                "    let xs: int[] = [0, 4];\n"
                "    print(meandevabs(xs));\n"
                "    return 0;\n"
                "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 31},
                 "contentChanges": [{"text": meandevabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 38, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 12}}})
r = recv()
assert "meandevabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "mean absolute deviation of absolute values" in r["result"]["contents"]["value"], r
assert "empty and null panic" in r["result"]["contents"]["value"], r


# hover over madabs builtin, completion already checked above
madabs_doc = ("fn main() -> int {\n"
              "    let xs: int[] = [0, 4];\n"
              "    print(madabs(xs));\n"
              "    return 0;\n"
              "}\n")
send({"jsonrpc": "2.0", "method": "textDocument/didChange",
      "params": {"textDocument": {"uri": uri, "version": 32},
                 "contentChanges": [{"text": madabs_doc}]}})
r = recv()
assert r["params"]["diagnostics"] == [], r
send({"jsonrpc": "2.0", "id": 39, "method": "textDocument/hover",
      "params": {"textDocument": {"uri": uri},
                 "position": {"line": 2, "character": 12}}})
r = recv()
assert "madabs(arr) -> int" in r["result"]["contents"]["value"], r
assert "median absolute deviation of absolute values" in r["result"]["contents"]["value"], r
assert "empty and null panic" in r["result"]["contents"]["value"], r

send({"jsonrpc": "2.0", "id": 5, "method": "shutdown", "params": None})
r = recv()
assert r["id"] == 5 and r["result"] is None, r
send({"jsonrpc": "2.0", "method": "exit", "params": None})
assert proc.wait(timeout=10) == 0
print("LSP TESTS PASSED")
