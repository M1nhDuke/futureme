import { jsxRenderer } from "hono/jsx-renderer";
import { Layout } from "./views/layout";

declare module "hono" {
  interface ContextRenderer {
    (content: string | Promise<string>, props: { title: string }): Response | Promise<Response>;
  }
}

/** Wraps every c.render(...) in the site layout (with <!DOCTYPE html>). */
export const renderer = jsxRenderer(({ children, title }) => <Layout title={title}>{children}</Layout>);
