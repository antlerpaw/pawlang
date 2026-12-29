{
  description = "PawLang - an agent programming language with its own self-hosted compiler";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-25.05";

  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" ]; # codegen targets x86-64
      forAllSystems = nixpkgs.lib.genAttrs systems;
    in
    {
      overlays.default = final: prev: {
        pawlang = final.callPackage ./package.nix { };
        buildPawPackage = import ./lib/build-paw-package.nix { pkgs = final; };
      };

      packages = forAllSystems (system:
        let
          pkgs = import nixpkgs {
            inherit system;
            overlays = [ self.overlays.default ];
          };
        in
        {
          pawlang = pkgs.pawlang;
          default = pkgs.pawlang;

          # Example program built with buildPawPackage.
          swarm-manager = pkgs.buildPawPackage {
            pname = "swarm-manager";
            version = "0.1.0";
            src = ./examples;
            main = "swarm-manager.paw";
            meta.description = "Swarm Manager, written in PawLang";
          };
        });

      # lib.buildPawPackage pkgs { ... } for use without the overlay.
      lib.buildPawPackage = pkgs:
        import ./lib/build-paw-package.nix {
          pkgs = pkgs // { pawlang = self.packages.${pkgs.system}.pawlang; };
        };

      checks = forAllSystems (system:
        let
          pkgs = import nixpkgs {
            inherit system;
            overlays = [ self.overlays.default ];
          };
          project = pkgs.runCommand "paw-project" { } ''
            mkdir -p "$out/chapter one"
            cp ${./examples/beacon.paw} "$out/main.paw"
            cp "$out/main.paw" "$out/chapter one/call & answer.paw"
          '';
          fromOverlay = pkgs.buildPawPackage {
            pname = "beacon";
            version = "1";
            src = project;
            nativeBuildInputs = [ pkgs.hello ];
            preBuild = "hello >/dev/null";
            doCheck = true;
            checkPhase = ''test "$(./beacon)" = "pex i senis"'';
          };
          fromLib = self.lib.buildPawPackage nixpkgs.legacyPackages.${system} {
            pname = "relay";
            version = "1";
            src = project;
            main = "chapter one/call & answer.paw";
          };
        in {
          buildPawPackage = pkgs.runCommand "paw-package-test" { } ''
            test "$(${fromOverlay}/bin/beacon)" = "pex i senis"
            test "$(${fromLib}/bin/relay)" = "pex i senis"
            touch "$out"
          '';
          driver = pkgs.runCommand "paw-driver-test" { } ''
            export TMPDIR="$PWD/scratch"
            mkdir "$TMPDIR"
            paw=${pkgs.pawlang}/bin/paw
            "$paw" build ${project}/main.paw -o "my beacon"
            test "$("./my beacon")" = "pex i senis"
            test "$("$paw" run ${project}/main.paw)" = "pex i senis"
            if "$paw" build ${project}/main.paw -o; then exit 1; fi
            test -z "$(ls -A "$TMPDIR")"
            touch "$out"
          '';
        });

      devShells = forAllSystems (system:
        let pkgs = nixpkgs.legacyPackages.${system};
        in {
          default = pkgs.mkShell {
            packages = [ self.packages.${system}.pawlang pkgs.gcc ];
          };
        });
    };
}
