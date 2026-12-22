// Public Supabase settings. The publishable key is meant to be public: it can only do what
// row-level security allows anonymous visitors to do (the CLI embeds the same key).
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://qukqahhbhrpthplpiuzm.supabase.co";
export const SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_JkeG48jjvJRPtUFoLmWgAg_ogV7-Rpn";

export const REPO_URL = "https://github.com/AadityaUniyal/PhantomGate";

/** Installs the CLI from this repository; needs Go 1.24 or newer. */
export const CLI_INSTALL = "go install github.com/AadityaUniyal/PhantomGate/cli/cmd/phantomgate@latest";

/** Canonical address, for link previews, robots.txt and the sitemap. */
export const SITE_URL = "https://phantomgate.vercel.app";
