import type { App } from "@slack/bolt";

export type SlackClient = App["client"];

/**
 * Uploads an image privately (not posted anywhere) and returns its file ID. The same bot
 * token must upload and post, or Slack won't let the message show the file.
 *
 * Two ways to show it:
 * - In an image block as `slack_file: { id }`. Slack shows a still thumbnail, so GIFs don't play.
 * - Attached to a message with `chat.update({ file_ids: [id] })`. Slack shows it like a shared
 *   file, below the message's blocks, and GIFs play. `title` is the label above it.
 */
export async function uploadImage(
  client: SlackClient,
  data: Buffer,
  filename: string,
  altText: string,
  title?: string,
): Promise<string> {
  const args = title ? { file: data, filename, alt_text: altText, title } : { file: data, filename, alt_text: altText };
  // uploadV2 is typed loosely; it resolves to one files.completeUploadExternal response per upload.
  const res = (await client.files.uploadV2(args)) as {
    files?: Array<{ files?: Array<{ id?: string }> }>;
  };
  const id = res.files?.[0]?.files?.[0]?.id;
  if (!id) throw new Error("Slack accepted the upload but returned no file ID");
  return id;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Slack builds an upload's previews in the background (about 1.5s in testing). A file attached
 * before that shows as a plain file chip until the preview pops in, so give it a moment.
 * (Checking for real would need the files:read scope; a short wait is simpler.)
 */
export function waitForPreview(): Promise<void> {
  return sleep(1500).then(() => undefined);
}

/**
 * Slack rejects blocks that reference a file it's still processing (`invalid_blocks`,
 * "invalid slack file"). In testing that took about 1.5s after upload. Retry with backoff
 * for up to about 8s before giving up.
 */
export async function withFileRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [500, 1000, 1500, 2000, 3000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const code = (err as { data?: { error?: string } }).data?.error;
      const delay = delays[attempt];
      if (code !== "invalid_blocks" || delay === undefined) throw err;
      await sleep(delay);
    }
  }
}
