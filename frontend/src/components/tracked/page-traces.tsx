/** A patch of the circuit behind the top of a page, fading out on every side. The page's `main` has to be `relative`. */
export function PageTraces() {
  return (
    <div
      aria-hidden
      className="absolute inset-x-0 top-0 h-[40rem] bg-[url(/traces.svg)] bg-[position:80%_32%] bg-no-repeat opacity-35 mask-[radial-gradient(60%_75%_at_82%_35%,black,transparent)]"
    />
  );
}
