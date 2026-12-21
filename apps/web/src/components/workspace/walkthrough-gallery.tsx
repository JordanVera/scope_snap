import type { ProjectGallery } from "@scopesnap/validators";
import Link from "next/link";

export function WalkthroughGallery({
  gallery,
  projectId,
}: {
  gallery: ProjectGallery;
  projectId: string;
}) {
  return (
    <section className="mt-12">
      <h2 className="text-2xl font-semibold">Walkthroughs</h2>
      {gallery.walkthroughs.length === 0 ? (
        <p className="text-muted mt-4 text-base">No walkthrough has synced for this project.</p>
      ) : null}
      {gallery.walkthroughs.length > 0 && !gallery.storageConfigured ? (
        <p className="text-muted mt-4 text-base">
          Server playback needs object storage configured. Files stay on the phone until then.
        </p>
      ) : null}
      {gallery.walkthroughs.length > 0 && gallery.storageConfigured && !gallery.processingConfigured ? (
        <p className="text-muted mt-4 text-base">
          Media processing is not configured, so thumbnails, audio, and frames are not being made.
        </p>
      ) : null}
      <div className="mt-6 flex flex-col gap-8">
        {gallery.walkthroughs.map((walkthrough) => (
          <article key={walkthrough.id} className="border-border bg-surface rounded-md border p-4">
            <p className="text-sm tracking-[0.18em] uppercase">
              {walkthrough.status === "recording" ? "Recording" : "Review"}
            </p>
            <Link
              href={`/app/projects/${projectId}/walkthroughs/${walkthrough.id}`}
              className="text-primary mt-2 inline-flex min-h-12 items-center text-sm"
            >
              Review scope
            </Link>
            {walkthrough.interrupted ? (
              <p className="mt-2 text-sm">
                The phone reported that the OS stopped the recording. Segments saved before that are listed.
              </p>
            ) : null}
            {walkthrough.items.length === 0 ? (
              <p className="text-muted mt-4 text-sm">Nothing has synced for this walkthrough yet.</p>
            ) : null}
            <ul className="mt-4 flex flex-col gap-4">
              {walkthrough.items.map((item) => (
                <li key={item.id} className="border-border rounded-md border px-4 py-3">
                  <p className="text-base">{item.label}</p>
                  {item.detail ? <p className="text-muted mt-1 text-sm">{item.detail}</p> : null}
                  {item.kind === "video" && item.playbackUrl ? (
                    <video
                      className="mt-3 w-full rounded-md"
                      controls
                      poster={item.thumbnailUrl ?? undefined}
                      preload="metadata"
                      src={item.playbackUrl}
                    />
                  ) : null}
                  {item.kind === "video" && !item.playbackUrl ? (
                    <p className="text-muted mt-2 text-sm">The recording has not finished uploading.</p>
                  ) : null}
                  {item.kind === "voice" && item.playbackUrl ? (
                    <audio className="mt-3 w-full" controls preload="metadata" src={item.playbackUrl} />
                  ) : null}
                  {item.audioUrl ? (
                    <div className="mt-3">
                      <p className="text-muted text-sm">Extracted audio</p>
                      <audio className="mt-1 w-full" controls preload="metadata" src={item.audioUrl} />
                    </div>
                  ) : null}
                  {(item.kind === "photo" || item.kind === "frame") && (item.playbackUrl || item.thumbnailUrl) ? (
                    <img
                      alt={item.label}
                      className="mt-3 max-h-80 w-full rounded-md object-cover"
                      src={item.thumbnailUrl ?? item.playbackUrl ?? ""}
                    />
                  ) : null}
                  {(item.kind === "photo" || item.kind === "frame") && !item.playbackUrl && !item.thumbnailUrl ? (
                    <p className="text-muted mt-2 text-sm">
                      {item.kind === "frame"
                        ? "The frame is not ready."
                        : "The photo has not finished uploading."}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}
