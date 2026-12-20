<script setup lang="ts">
/**
 * The one button of the app (T9, S1).
 *
 * Before this component every screen wrote its own `<button>`: the
 * invitation of the header of the five lists, the pencil of a row, the
 * logout of the settings. Each of them decided its own radius, its own
 * height and its own focus ring, and the result was five near-copies of
 * the same control.
 *
 * The vocabulary is flat (S1): 32 px of height, `rounded-md`, never a
 * pill, and the focus ring is the one of the repo, so the keyboard always
 * finds the control it is on.
 *
 * The variants are paints, not sizes: `primary` is the one solid action of
 * a screen, `secondary` is a quiet action, `ghost` is an icon action and
 * `danger` is the same icon action when it destroys something (it says
 * itself in red on hover instead of painting a red block).
 */
withDefaults(
  defineProps<{
    /** The paint of the button. */
    variant?: "primary" | "secondary" | "ghost" | "danger" | undefined;
    /** `md` is a control with a label, `icon` is the square of a row. */
    size?: "md" | "icon" | undefined;
    type?: "button" | "submit" | "reset" | undefined;
    disabled?: boolean | undefined;
  }>(),
  {
    variant: "secondary",
    size: "md",
    type: "button",
    disabled: false,
  },
);

const VARIANTS = {
  primary: "bg-primary text-primary-foreground hover:bg-primary-hover",
  secondary: "border border-rule bg-surface text-text-primary hover:bg-zone",
  ghost: "text-text-secondary hover:bg-selected hover:text-text-primary",
  danger: "text-text-secondary hover:bg-selected hover:text-error",
} as const;

const SIZES = {
  md: "h-8 gap-2 rounded-md px-3 text-sm",
  // The square of an icon action: 24 px, the radius the icon actions of
  // the app already had (`rounded`, not a pill).
  icon: "size-6 rounded",
} as const;
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    class="inline-flex items-center justify-center font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-60"
    :class="[VARIANTS[variant], SIZES[size]]"
  >
    <slot />
  </button>
</template>
