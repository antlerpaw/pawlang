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
, meta ? { }
, ...
}@args:

pkgs.stdenv.mkDerivation (args // {
  inherit pname version src meta;

  nativeBuildInputs = [ pkgs.pawlang pkgs.stdenv.cc ];

  buildPhase = ''
    runHook preBuild
    pawc ${main} -o ${pname}.s
    $CC -O2 -o ${pname} ${pname}.s ${pkgs.pawlang}/share/pawlang/runtime.c
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall
    install -Dm755 ${pname} $out/bin/${pname}
    runHook postInstall
  '';
})
