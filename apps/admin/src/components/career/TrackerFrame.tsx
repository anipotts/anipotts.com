import { useState, useSyncExternalStore } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { LoadingSkeleton, Still } from "../workspace/Workspace";
import { BREAKPOINT_MIN } from "../../lib/breakpoints";

const WIDE = `(min-width: ${BREAKPOINT_MIN.large}px)`;
const media = () =>
  typeof window.matchMedia === "function" ? window.matchMedia(WIDE) : null;

function subscribe(changed: () => void) {
  const query = media();
  query?.addEventListener("change", changed);
  return () => query?.removeEventListener("change", changed);
}

/** Whether the screen has room for a spreadsheet: the sidebar's boundary. The
 * server cannot know, so it draws the desktop page. */
export function useTrackerRoom(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => media()?.matches ?? false,
    () => true,
  );
}

const Rows = () => (
  <LoadingSkeleton rows={20} columns={5} label="the tracker" />
);

/** The real spreadsheet, in the space the page has left. Google decides who
 * may see it from the browser's own Google sign-in. Nothing here can cover
 * what the frame shows, so while private content is hidden it never loads. */
export function TrackerFrame({
  tracker,
  covered,
}: {
  tracker: string | null;
  covered: boolean;
}) {
  const [loaded, setLoaded] = useState<string | null>(null);
  if (covered)
    return (
      <VStack className="career-tracker">
        <Still>
          <Rows />
        </Still>
      </VStack>
    );
  return (
    <VStack className="career-tracker">
      {loaded !== tracker || !tracker ? <Rows /> : null}
      {tracker && (
        <iframe
          title="Career tracker"
          src={`${tracker}?rm=minimal`}
          onLoad={() => setLoaded(tracker)}
          data-loaded={loaded === tracker}
        />
      )}
    </VStack>
  );
}
