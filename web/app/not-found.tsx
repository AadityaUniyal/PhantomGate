import Link from "next/link";
import { SearchBox } from "@/components/search-box";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export default function NotFound() {
  return (
    <>
    <SiteHeader />
    <main id="main" className="mx-auto max-w-[1200px] px-6 pt-20">
      <h1 className="text-[36px] font-semibold leading-[44px]">Nothing here</h1>
      <p className="mt-3 max-w-prose text-muted">
        This page does not exist, or the package name in the address is not a valid PyPI or npm name. Look one up as{" "}
        <span className="font-mono text-text">pypi:name</span> or <span className="font-mono text-text">npm:name</span>:
      </p>
      <div className="mt-6">
        <SearchBox large />
      </div>
      <Link href="/" className="mt-8 inline-block text-accent hover:underline">
        Back to the home page
      </Link>
    </main>
    <SiteFooter />
    </>
  );
}
