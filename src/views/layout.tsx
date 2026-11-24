import type { Child } from "hono/jsx";

export function Layout({ title, children }: { title: string; children?: Child }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{title === "Future Me" ? title : `${title} · Future Me`}</title>
        <link rel="stylesheet" href="/static/app.css" />
        <script src="/static/app.js" defer></script>
      </head>
      <body>
        <header class="site">
          <a class="brand" href="/">
            ✉ Future Me
          </a>
          <nav>
            <a href="/new">Write</a>
            <a href="/archive">Archive</a>
            <a href="/export">Export</a>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
