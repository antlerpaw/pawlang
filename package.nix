{ lib, stdenv }:

stdenv.mkDerivation {
  pname = "pawlang";
  version = "0.1.0";
  src = ./.;

  # Stage 0: bootstrap compiler in C.
  # Stage 1: that compiler compiles the PawLang compiler written
  #          in PawLang (selfhost/pawc.paw).
  # The installed `pawc` is the self-hosted compiler.
  buildPhase = ''
    runHook preBuild
    $CC -O2 -Wall -o pawc-bootstrap src/pawc.c
    ./pawc-bootstrap selfhost/pawc.paw -o pawc.s
    $CC -O2 -o pawc pawc.s src/runtime.c
    runHook postBuild
  '';

  # Verify the fixed point: the self-hosted compiler compiling
  # itself must produce byte-identical assembly.
  doCheck = true;
  checkPhase = ''
    runHook preCheck
    ./pawc selfhost/pawc.paw -o pawc-stage2.s
    cmp pawc.s pawc-stage2.s
    ./pawc examples/hello.paw -o hello.s
    $CC -O2 -o hello hello.s src/runtime.c
    ./hello | grep -q "610"
    runHook postCheck
  '';

  installPhase = ''
    runHook preInstall
    install -Dm755 pawc $out/bin/pawc
    install -Dm755 pawc-bootstrap $out/bin/pawc-bootstrap
    install -Dm644 src/runtime.c $out/share/pawlang/runtime.c
    install -Dm644 selfhost/pawc.paw $out/share/pawlang/pawc.paw
    cat > $out/bin/paw <<EOF
    #!/bin/sh
    # paw - PawLang driver: compile and optionally run a .paw file.
    set -eu
    cmd="\$1"; shift
    src="\$1"; shift
    out="a.out"
    if [ "\$cmd" = "build" ] && [ "\$#" -ge 2 ] && [ "\$1" = "-o" ]; then
      out="\$2"; shift 2
    fi
    tmp="\$(mktemp -d)"
    trap 'rm -rf "\$tmp"' EXIT
    $out/bin/pawc "\$src" -o "\$tmp/main.s"
    ${stdenv.cc}/bin/cc -O2 -o "\$tmp/prog" "\$tmp/main.s" $out/share/pawlang/runtime.c
    if [ "\$cmd" = "build" ]; then
      cp "\$tmp/prog" "\$out"
    elif [ "\$cmd" = "run" ]; then
      exec "\$tmp/prog" "\$@"
    else
      echo "usage: paw build <file.paw> [-o prog] | paw run <file.paw> [args...]" >&2
      exit 1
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
