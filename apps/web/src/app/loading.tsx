// Shown the moment a link is clicked, while the next page loads on the server.
export default function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="mx-auto max-w-[480px] px-4 py-8 md:max-w-4xl md:py-14"
    >
      <div className="flex animate-pulse flex-col gap-4 motion-reduce:animate-none">
        <div className="bg-subtle h-8 w-2/3 rounded-lg" />
        <div className="bg-subtle h-4 w-full rounded" />
        <div className="bg-subtle h-4 w-5/6 rounded" />
        <div className="bg-subtle mt-4 h-32 w-full rounded-xl" />
        <div className="bg-subtle h-12 w-full rounded-[10px]" />
      </div>
    </div>
  );
}
