# Releasing

## What is published

| npm package | Holds | Installed on |
|---|---|---|
| `fast-knip` | `npm/fknip.js`, which starts the program | every system |
| `fknip-linux-x64`, `fknip-linux-arm64` | the program, for glibc 2.34 or later | Linux with glibc |
| `fknip-linux-x64-musl`, `fknip-linux-arm64-musl` | the program, without any library | every Linux |
| `fknip-darwin-arm64` | the program | macOS on Apple silicon |

On x64 the programs need a processor from 2009 or later (x86-64-v2).

The packages with a program are optional dependencies of `fast-knip`. npm, pnpm, Yarn and Bun install
those whose `os`, `cpu` and `libc` fit. There is no install script, as package managers block them.

On Linux `npm/fknip.js` takes the glibc program where it can start, and the musl one on Alpine and
on older systems. The musl program is 20 to 60 % slower on large projects.

The same programs are attached to a GitHub release, with their checksums.

## Making a release

1. Set the version in `pkg/config/help.blood` and `apps/fknip/package.blood`, and give it a
   section in `CHANGELOG.md`.
2. Run the "Release" workflow by hand. It builds and tries everything, and publishes nothing.
3. Push the tag:

   ```sh
   git tag v0.1.3
   git push origin v0.1.3
   ```

The workflow builds on each system, installs the packages there, compares each program with knip
on every case, then publishes. When it stops halfway, start the failed jobs again: what is already
on npm is left alone. A version published on npm cannot be replaced: fix it with a new one.

Versions up to 0.1.2 were published by hand, for Linux only. Do not push tags for them.

## Rights on npm

The workflow uses the secret `NPM_FKNIP` of the repository: a granular access token with the
permission "Read and write" on all packages (`fknip-darwin-arm64` does not exist before its first
release) and "Bypass 2FA".

npm plans to [end publishing with such tokens](https://blog.github.com/changelog/2026-12-14-npm-ending-bypass-2fa-direct-publishing-feb-28-2027-whats-next-ga/)
on 28 February 2027. Once a package exists, add a
[trusted publisher](https://docs.npmjs.com/trusted-publishers) in the settings of each of the six
packages: GitHub Actions, repository `Salnika/fknip`, workflow `release.yml`, with `npm publish`
allowed. npm then uses it before the token, and the secret can be deleted.

## Trying it here

```sh
tools/release/build.sh                               # build/release, for this system
node tools/release/npm-packages.cjs --only linux-x64 # build/npm
node tools/release/try-packages.cjs                  # installs them in a new project
```
