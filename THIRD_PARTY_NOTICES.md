# Third-party notices

Concierge itself is MIT (see `LICENSE`). It uses packages under other licences. Their full texts ship inside each package in `node_modules` (and in the Docker image).

| Package | Licence | Notes |
| --- | --- | --- |
| [elkjs](https://github.com/kieler/elkjs) | EPL-2.0 (offered as EPL-2.0 or GPL-3.0-or-later; Concierge uses it under EPL-2.0) | Used unmodified for graph layout. Source: <https://github.com/kieler/elkjs>. |
| [khroma](https://github.com/fabiospampinato/khroma) | MIT | Its `package.json` omits the licence field; the licence file in the package is MIT. |
| [@fontsource-variable/inter](https://github.com/fontsource/font-files) | OFL-1.1 | The Inter typeface. |
| [dompurify](https://github.com/cure53/DOMPurify) | MPL-2.0 OR Apache-2.0 | Used unmodified, under Apache-2.0. |
| [node-forge](https://github.com/digitalbazaar/forge) | BSD-3-Clause OR GPL-2.0 | Used under BSD-3-Clause. |
| [simple-icons](https://github.com/simple-icons/simple-icons) | CC0-1.0 | The logos of GitHub, Linear and other services. |
| [@lobehub/icons-static-svg](https://github.com/lobehub/lobe-icons) | MIT | The logos of the model makers. |

The logos are trademarks of their companies, shown only to say which service is meant; none of them endorses Concierge.

Everything else in production dependencies is MIT, ISC, BSD, Apache-2.0 or Unlicense. List them with `pnpm licenses list --prod`.
