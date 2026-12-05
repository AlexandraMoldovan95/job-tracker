# Fonts (self-hosted)

The same font files Google Fonts serves, downloaded once from Google Fonts (latin and latin-ext
subsets only) and kept here, so a visitor's browser loads them from this site and never contacts
Google. Each family is under the SIL Open Font License 1.1, which allows this; its licence is the
`OFL-*.txt` file next to it. `fonts.css` holds the `@font-face` rules.

| Family | Files | Licence |
|---|---|---|
| Orbitron | `orbitron-latin.woff2` | `OFL-Orbitron.txt` |
| Share Tech Mono | `share-tech-mono-latin.woff2` | `OFL-ShareTechMono.txt` |

If the site starts using a weight that isn't listed in `fonts.css`, add its rule too (the variable
font files already contain every weight).
