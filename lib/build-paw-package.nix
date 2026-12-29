# buildPawPackage: build a PawLang program, in the spirit of
# buildGoPackage / buildRustPackage.
#
# Usage (with the pawlang overlay applied):
#
#   buildPawPackage {
#     pname = "swarm-manager";
#     version = "0.1.0";
#     src = ./.;
#     main = "main.paw";   # optional, defaults to "main.paw"
#   }
#
# It compiles the PawLang source to x86-64 assembly with pawc
# (the self-hosted compiler), then assembles and links it with
# the PawLang runtime using the C compiler.
{ pkgs }:

{ pname
, version
, src
, main ? "main.paw"
, nativeBuildInputs ? [ ]
, meta ? { }
, ...
}@args:

pkgs.stdenv.mkDerivation (args // {
  inherit pname version src main;
  meta = { mainProgram = pname; } // meta;
  nativeBuildInputs = [ pkgs.pawlang pkgs.stdenv.cc ] ++ nativeBuildInputs;
  dontConfigure = args.dontConfigure or true;

  buildPhase = args.buildPhase or ''
    runHook preBuild
    # Keep shell syntax in file names literal. Prefix relative paths so
    # the compiler never interprets a leading dash as an option.
    case "$main" in
      /*) pawSource="$main" ;;
      *)  pawSource="./$main" ;;
    esac
    pawTmp="$(mktemp -d)"
    pawc "$pawSource" -o "$pawTmp/main.s"
    "$CC" -O2 -o "./$pname" "$pawTmp/main.s" "${pkgs.pawlang}/share/pawlang/runtime.c"
    runHook postBuild
  '';

  installPhase = args.installPhase or ''
    runHook preInstall
    install -Dm755 "./$pname" "$out/bin/$pname"
    runHook postInstall
  '';
})
