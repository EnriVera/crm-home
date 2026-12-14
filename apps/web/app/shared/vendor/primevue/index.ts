/**
 * The PrimeVue surface of the app (PRD-v5 §10.2, D-v5-2, S6).
 *
 * PrimeVue is installed by `@primevue/nuxt-module` with the auto-import off,
 * so no component is registered globally: the app imports it from here. This
 * folder is the only place in the app allowed to import `primevue/*`
 * (eslint.config.ts, guard 1), which keeps the dependency direction of
 * PRD-v4 §11.4: the library enters through the vendor wrappers and the rest of
 * the app never touches it.
 *
 * The wrappers of the sibling folders (toast/, dnd/, otp-input/) re-export the
 * library as it is; this one does the same for PrimeVue, so a component that
 * needs a project default gets it in a single place instead of in every call
 * site.
 *
 * The components are listed by the surface they belong to. A component that
 * the app does not use is not exported: the export list is the contract of the
 * wrapper, and it grows with the screens that need it.
 */

// The theme of the app (the preset over `aura-compat` and its options).
export { default as PrimeVueTheme } from "./preset";

// --- Forms -----------------------------------------------------------------
export { default as AutoComplete } from "primevue/autocomplete";
export { default as Button } from "primevue/button";
export { default as Checkbox } from "primevue/checkbox";
export { default as DatePicker } from "primevue/datepicker";
export { default as FloatLabel } from "primevue/floatlabel";
export { default as InputGroup } from "primevue/inputgroup";
export { default as InputNumber } from "primevue/inputnumber";
export { default as InputOtp } from "primevue/inputotp";
export { default as InputText } from "primevue/inputtext";
export { default as Label } from "primevue/label";
export { default as Listbox } from "primevue/listbox";
export { default as MultiSelect } from "primevue/multiselect";
export { default as Password } from "primevue/password";
export { default as RadioButton } from "primevue/radiobutton";
export { default as Rating } from "primevue/rating";
export { default as Select } from "primevue/select";
export { default as SelectButton } from "primevue/selectbutton";
export { default as Slider } from "primevue/slider";
export { default as Textarea } from "primevue/textarea";
export { default as ToggleButton } from "primevue/togglebutton";
export { default as ToggleSwitch } from "primevue/toggleswitch";

// --- Data ------------------------------------------------------------------
export { default as Column } from "primevue/column";
export { default as DataTable } from "primevue/datatable";
export { default as Paginator } from "primevue/paginator";
export { default as Tree } from "primevue/tree";
export { default as TreeTable } from "primevue/treetable";

// --- Overlays --------------------------------------------------------------
export { default as CommandMenu } from "primevue/commandmenu";
export { default as ConfirmDialog } from "primevue/confirmdialog";
export { default as ConfirmPopup } from "primevue/confirmpopup";
export { default as ContextMenu } from "primevue/contextmenu";
export { default as Dialog } from "primevue/dialog";
export { default as Drawer } from "primevue/drawer";
export { default as Menu } from "primevue/menu";
export { default as Popover } from "primevue/popover";
export { default as Toast } from "primevue/toast";
export { default as Tooltip } from "primevue/tooltip";

// --- Navigation and layout -------------------------------------------------
export { default as Accordion } from "primevue/accordion";
export { default as AccordionContent } from "primevue/accordioncontent";
export { default as AccordionHeader } from "primevue/accordionheader";
export { default as AccordionPanel } from "primevue/accordionpanel";
export { default as Breadcrumb } from "primevue/breadcrumb";
export { default as MeterGroup } from "primevue/metergroup";
export { default as ScrollPanel } from "primevue/scrollpanel";
export { default as Splitter } from "primevue/splitter";
export { default as Step } from "primevue/step";
export { default as StepItem } from "primevue/stepitem";
export { default as StepList } from "primevue/steplist";
export { default as StepPanel } from "primevue/steppanel";
export { default as StepPanels } from "primevue/steppanels";
export { default as Stepper } from "primevue/stepper";
export { default as Steps } from "primevue/steps";
export { default as Tab } from "primevue/tab";
export { default as TabList } from "primevue/tablist";
export { default as TabPanel } from "primevue/tabpanel";
export { default as TabPanels } from "primevue/tabpanels";
export { default as Tabs } from "primevue/tabs";

// --- Content ----------------------------------------------------------------
export { default as Avatar } from "primevue/avatar";
export { default as Badge } from "primevue/badge";
export { default as Card } from "primevue/card";
export { default as Chip } from "primevue/chip";
export { default as Divider } from "primevue/divider";
export { default as Message } from "primevue/message";
export { default as ProgressBar } from "primevue/progressbar";
export { default as ProgressSpinner } from "primevue/progressspinner";
export { default as Skeleton } from "primevue/skeleton";
export { default as Tag } from "primevue/tag";
export { default as Timeline } from "primevue/timeline";
