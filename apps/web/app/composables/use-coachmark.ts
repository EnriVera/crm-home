import { getCurrentInstance, onMounted, ref, type Ref } from "vue";

/**
 * useCoachmark: the first-run hints of the app (F59, T15, S2).
 *
 * A coachmark teaches a control the screen does not explain by itself and
 * then gets out of the way: the second visit is not a tutorial, so a
 * dismissal is remembered and never undone by a reload.
 *
 * The choice lives in the browser, like the width of the sidebar and the
 * theme: the same `localStorage` read and write, with the try/catch that
 * keeps a blocked storage from breaking the screen (stores/sidebar.ts).
 * The read happens on mount, so the server and the first client render
 * agree and the hint appears without a hydration mismatch.
 */

/** The value a dismissed coachmark leaves in the storage. */
const DISMISSED = "true";

function storageKey(id: string): string {
  return `coachmark_${id}_dismissed`;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    // A blocked storage must not stop the screen from painting.
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: the dismissal lasts as long as the tab is open.
  }
}

export interface Coachmark {
  /** Whether the hint is on screen right now. */
  visible: Ref<boolean>;
  /** Hides the hint and remembers the choice. */
  dismiss: () => void;
}

/**
 * The coachmark of one surface, by id.
 *
 * Every id is its own hint: dismissing the one of the timer says nothing
 * about the others.
 */
export function useCoachmark(id: string): Coachmark {
  const visible = ref(false);

  function restore() {
    visible.value = read(storageKey(id)) !== DISMISSED;
  }

  // A component reads on mount (no hydration mismatch); a caller that is
  // not a component (a plain scope, a test) reads right away.
  if (getCurrentInstance()) onMounted(restore);
  else restore();

  function dismiss() {
    visible.value = false;
    write(storageKey(id), DISMISSED);
  }

  return { visible, dismiss };
}
