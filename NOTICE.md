# Squares on the Block: license and notices

Copyright (C) 2026 Squares on the Block

The code in this repository is free software: you can redistribute it and/or modify it under the terms of the GNU
Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at
your option) any later version. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without
even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. The full text is in [LICENSE](LICENSE).

## Additional terms under section 7 of the license

1. **Attribution (section 7(b)).** If you convey this code or a work based on it, or let people use a work based on it
   over a network, keep this file and the copyright notices in the source, and include the following in the legal
   notices your work displays:

   > Based on Squares on the Block (squaresontheblock.com).

2. **Names and marks (section 7(e)).** The license gives no right to use the name "Squares on the Block", the domain
   squaresontheblock.com, or the four-square logo, except to give the attribution above and to say truthfully where the
   code came from. A work based on this code must use its own name and logo.

## What the license does not cover

- The name and logo (see above), including `site/public/favicon.svg` and `site/public/share.png`.
- The Official Rules, Terms of Use and Privacy Policy in `site/src/legal/`. They are published for people using the
  site. All rights in them are reserved.

## The contracts in `src/`

The four contracts in `src/` carry the header `GPL-3.0-or-later`, exactly as they were deployed and as their source is
published on Sourcify, so that the code here still builds to the contracts on the chain. You may use them under that
license or, as it allows through its section 13, together with the rest of this repository under the GNU Affero General
Public License. Contracts for later boards will carry the Affero header.

## Code from others

- `lib/` holds forge-std (MIT or Apache-2.0) and OpenZeppelin Contracts (MIT), each under its own license file.
- The proof scripts in `proofs/` use Reclaim Protocol's attestor-core (AGPL-3.0) and other packages listed in
  `proofs/package.json`; the site uses the packages listed in `site/package.json`. Each is under its own license.
- The fonts served by the site are IBM Plex Mono and Space Grotesk, under the SIL Open Font License 1.1.
