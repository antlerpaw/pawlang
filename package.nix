{ lib, stdenv, coreutils }:

stdenv.mkDerivation {
  pname = "pawlang";
  version = "0.2.0";
  src = ./.;

  # The main implementation is compiler/pawc.paw, written in
  # PawLang. bootstrap/pawc.c exists only to bootstrap it:
  # stage 0 (C) compiles compiler/pawc.paw into stage 1, and
  # stage 1 (self-hosted) is the installed `pawc`. It also
  # compiles the LSP server (lsp/paw-lsp.paw, written in PawLang).
  buildPhase = ''
    runHook preBuild
    $CC -O2 -Wall -o pawc-bootstrap bootstrap/pawc.c
    ./pawc-bootstrap compiler/pawc.paw -o pawc.s
    $CC -O2 -o pawc pawc.s runtime/runtime.c
    ./pawc lsp/paw-lsp.paw -o paw-lsp.s
    $CC -O2 -o paw-lsp paw-lsp.s runtime/runtime.c
    runHook postBuild
  '';

  # Verify the fixed point: the self-hosted compiler compiling
  # itself must produce byte-identical assembly.
  doCheck = true;
  checkPhase = ''
    runHook preCheck
    ./pawc compiler/pawc.paw -o pawc-stage2.s
    cmp pawc.s pawc-stage2.s
    ./pawc examples/hello.paw -o hello.s
    $CC -O2 -o hello hello.s runtime/runtime.c
    ./hello | grep -q "610"
    runHook postCheck
  '';

  installPhase = ''
    runHook preInstall
    install -Dm755 pawc $out/bin/pawc
    install -Dm755 paw-lsp $out/bin/paw-lsp
    install -Dm755 pawc-bootstrap $out/bin/pawc-bootstrap
    install -Dm644 runtime/runtime.c $out/share/pawlang/runtime.c
    install -Dm644 compiler/pawc.paw $out/share/pawlang/pawc.paw
    install -Dm644 lsp/paw-lsp.paw $out/share/pawlang/paw-lsp.paw
    cat > "$out/bin/paw" <<EOF
    #!${stdenv.shell}
    prefix="$out"
    EOF
    cat >> "$out/bin/paw" <<'EOF'
    set -eu
    usage() {
      echo "usage: paw build <file.paw> [-o prog] | paw run <file.paw> [args...]" >&2
      exit 1
    }
    [ "$#" -ge 2 ] || usage
    cmd="$1"
    src="$2"
    shift 2
    case "$cmd" in
      build)
        out=a.out
        if [ "$#" -ne 0 ]; then
          [ "$#" -eq 2 ] && [ "$1" = "-o" ] && [ -n "$2" ] || usage
          out="$2"
        fi
        [ "$src" != "$out" ] || usage
        ;;
      run) ;;
      *) usage ;;
    esac
    tmp="$(${coreutils}/bin/mktemp -d)"
    trap '${coreutils}/bin/rm -rf "$tmp"' EXIT
    "$prefix/bin/pawc" "$src" -o "$tmp/main.s"
    ${stdenv.cc}/bin/cc -O2 -o "$tmp/prog" "$tmp/main.s" "$prefix/share/pawlang/runtime.c"
    if [ "$cmd" = build ]; then
      ${coreutils}/bin/install -m755 -T -- "$tmp/prog" "$out"
    else
      # Keep the shell alive to run EXIT even when the program fails.
      "$tmp/prog" "$@"
    fi
    EOF
    chmod +x $out/bin/paw
    runHook postInstall
  '';

  meta = {
    description = "PawLang agent programming language and self-hosted compiler";
    homepage = "https://github.com/antlerpaw/pawlang";
    license = lib.licenses.mit;
    platforms = [ "x86_64-linux" ];
    mainProgram = "pawc";
  };
}
