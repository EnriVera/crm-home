import { toast } from "~/shared/vendor/toast";

/**
 * The feedback layer of the app (T6, F49).
 *
 * `app.vue` mounts a Toaster and, before this pass, nothing ever called
 * it: every create, update and delete happened in silence, and the only
 * way to know that something worked was to read the screen again.
 *
 * ONE CHANNEL PER MESSAGE: a toast announces itself (the container of the
 * Toaster is already an `aria-live` region), so this seam never writes to
 * the live region of T5. What has no toast at all, an inline error of an
 * open drawer, calls `announce` from the view instead.
 */

/** An action of the toast (an undo): its label and what it does. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

/**
 * How long a toast that carries an action stays on screen.
 *
 * The default of the library is 4 s, which is not enough to read a
 * message and reach for the action.
 */
const ACTION_DURATION = 8000;

export function useToast() {
  /** A mutation that worked. The action, when there is one, is the undo. */
  function success(message: string, action?: ToastAction) {
    return action
      ? toast.success(message, { action, duration: ACTION_DURATION })
      : toast.success(message);
  }

  /** A mutation that failed. An error never carries an action. */
  function error(message: string) {
    return toast.error(message);
  }

  return { success, error };
}
