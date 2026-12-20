import SiteLayout from "./(site)/layout";
import NothingHere, { metadata } from "./(site)/not-found";

export { metadata };

/** For an address that leads to no page at all: the same words, with the site's header and footer put around them here. */
export default function NotFound() {
  return (
    <SiteLayout>
      <NothingHere />
    </SiteLayout>
  );
}
