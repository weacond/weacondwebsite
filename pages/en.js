import Head from "next/head";
import LocaleAlias from "../components/LocaleAlias";

// /en — English language alias: sets English and redirects home (noindex, avoid duplicate content)

export default function EnAlias() {
  return (
    <>
      <Head>
        <title>English — Weacond</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <LocaleAlias locale="en" />
    </>
  );
}
