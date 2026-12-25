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

      devShells = forAllSystems (system:
        let pkgs = nixpkgs.legacyPackages.${system};
        in {
          default = pkgs.mkShell {
            packages = [ self.packages.${system}.pawlang pkgs.gcc ];
          };
        });
    };
}
