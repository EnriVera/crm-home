import { cleanup, render, screen } from "@testing-library/vue";
import { afterEach, describe, expect, it } from "vitest";
import Button from "~/ui/molecules/button.vue";
import ClientCard from "~/ui/molecules/client-card.vue";
import ConfigCard from "~/ui/molecules/config-card.vue";

/**
 * The card grids speak the vocabulary of the rows (DESIGN.md §12).
 *
 * `client-card.vue` and `config-card.vue` wrote their edit and delete
 * actions by hand, so a card and a row of the same list did not look the
 * same. The contract asserted here is not "there is a button": it is that
 * the action wears the skin of the `<Button>` of the repo and still says
 * what it said before: its test id, its accessible name and its event.
 */

const FOCUS_OUTLINE = [
  "focus-visible:outline-2",
  "focus-visible:outline-offset-2",
  "focus-visible:outline-focus",
] as const;

const CLIENT = {
  id: "c1",
  name: "Acme Studio",
  email: "hola@acme.test",
  phone: "+54 9 11 0000-1111",
  createdAt: new Date(),
  updatedAt: new Date(),
};

const DELETE_LABELS = {
  action: "Eliminar Web",
  confirm: "Eliminar Web",
  question: "¿Eliminar Web?",
  cancel: "Cancelar",
};

/** The classes of an element, sorted, so two skins compare as sets. */
function classSet(element: Element): string[] {
  return (element.getAttribute("class") ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .sort();
}

/**
 * The skin of a reference `<Button>` of the repo: the classes an action of
 * a card has to wear to be the same control as an action of a row.
 *
 * It renders the button alone, so the comparison is against the component
 * itself and not against a copy of its classes.
 */
function buttonSkin(variant: "ghost" | "danger"): string[] {
  render(Button, { props: { variant, size: "icon" } });
  const skin = classSet(screen.getByRole("button"));
  cleanup();
  return skin;
}

describe("the card grids speak the vocabulary of the rows (DESIGN.md §12)", () => {
  afterEach(cleanup);

  it("the edit action of the client card is a ghost button of the repo", () => {
    const ghost = buttonSkin("ghost");

    render(ClientCard, {
      props: {
        client: CLIENT,
        editLabel: "Editar Acme Studio",
        deleteLabel: "Eliminar Acme Studio",
      },
    });

    expect(classSet(screen.getByTestId("client-card-edit"))).toEqual(ghost);
  });

  it("the delete action of the client card is a danger button of the repo", () => {
    const danger = buttonSkin("danger");

    render(ClientCard, {
      props: {
        client: CLIENT,
        editLabel: "Editar Acme Studio",
        deleteLabel: "Eliminar Acme Studio",
      },
    });

    expect(classSet(screen.getByTestId("client-card-delete"))).toEqual(danger);
  });

  it("the edit action of the client card keeps its name and its event", () => {
    const view = render(ClientCard, {
      props: {
        client: CLIENT,
        editLabel: "Editar Acme Studio",
        deleteLabel: "Eliminar Acme Studio",
      },
    });

    const edit = screen.getByTestId("client-card-edit");
    expect(edit.getAttribute("aria-label")).toBe("Editar Acme Studio");
    expect((edit as HTMLButtonElement).type).toBe("button");

    edit.click();

    expect(view.emitted("edit")).toHaveLength(1);
  });

  it("the delete action of the client card keeps its name and its event", () => {
    const view = render(ClientCard, {
      props: {
        client: CLIENT,
        editLabel: "Editar Acme Studio",
        deleteLabel: "Eliminar Acme Studio",
      },
    });

    const remove = screen.getByTestId("client-card-delete");
    expect(remove.getAttribute("aria-label")).toBe("Eliminar Acme Studio");
    expect((remove as HTMLButtonElement).type).toBe("button");

    remove.click();

    expect(view.emitted("remove")).toHaveLength(1);
  });

  it("the actions of the client card keep the focus ring of the repo", () => {
    render(ClientCard, {
      props: {
        client: CLIENT,
        editLabel: "Editar Acme Studio",
        deleteLabel: "Eliminar Acme Studio",
      },
    });

    for (const testId of ["client-card-edit", "client-card-delete"]) {
      const action = screen.getByTestId(testId);
      for (const token of FOCUS_OUTLINE) {
        expect(action.className, `${testId}: ${token}`).toContain(token);
      }
      expect(action.className, testId).not.toContain("outline-none");
    }
  });

  it("the edit action of the config card is a ghost button of the repo", () => {
    const ghost = buttonSkin("ghost");

    render(ConfigCard, {
      props: {
        name: "Web",
        subtitle: "Diseño",
        editLabel: "Editar Web",
        deleteLabels: DELETE_LABELS,
      },
    });

    expect(classSet(screen.getByTestId("config-card-edit"))).toEqual(ghost);
  });

  it("the delete action of the config card is a danger button of the repo", () => {
    const danger = buttonSkin("danger");

    render(ConfigCard, {
      props: {
        name: "Web",
        subtitle: "Diseño",
        editLabel: "Editar Web",
        deleteLabels: DELETE_LABELS,
      },
    });

    expect(classSet(screen.getByTestId("config-delete"))).toEqual(danger);
  });

  it("the edit action of the config card keeps its name and its event", () => {
    const view = render(ConfigCard, {
      props: {
        name: "Web",
        subtitle: "Diseño",
        editLabel: "Editar Web",
        deleteLabels: DELETE_LABELS,
      },
    });

    const edit = screen.getByTestId("config-card-edit");
    expect(edit.getAttribute("aria-label")).toBe("Editar Web");
    expect((edit as HTMLButtonElement).type).toBe("button");

    edit.click();

    expect(view.emitted("edit")).toHaveLength(1);
  });

  it("the delete action of the config card still asks before it removes", async () => {
    const view = render(ConfigCard, {
      props: {
        name: "Web",
        subtitle: "Diseño",
        editLabel: "Editar Web",
        deleteLabels: DELETE_LABELS,
      },
    });

    const remove = screen.getByTestId("config-delete");
    expect(remove.getAttribute("aria-label")).toBe("Eliminar Web");

    remove.click();

    // A destructive action never fires from a single click.
    expect(view.emitted("remove") ?? []).toHaveLength(0);

    const yes = await screen.findByTestId("inline-confirm-yes");
    yes.click();

    expect(view.emitted("remove")).toHaveLength(1);
  });

  it("the actions of the config card keep the focus ring of the repo", () => {
    render(ConfigCard, {
      props: {
        name: "Web",
        subtitle: "Diseño",
        editLabel: "Editar Web",
        deleteLabels: DELETE_LABELS,
      },
    });

    for (const testId of ["config-card-edit", "config-delete"]) {
      const action = screen.getByTestId(testId);
      for (const token of FOCUS_OUTLINE) {
        expect(action.className, `${testId}: ${token}`).toContain(token);
      }
      expect(action.className, testId).not.toContain("outline-none");
    }
  });

  it("the cards keep their own layout", () => {
    render(ClientCard, {
      props: {
        client: CLIENT,
        editLabel: "Editar Acme Studio",
        deleteLabel: "Eliminar Acme Studio",
      },
    });

    const card = screen.getByTestId("client-card");
    expect(card.className).toContain("flex flex-col");

    const actions = screen.getByTestId("client-card-edit").parentElement;
    expect(actions?.className).toContain("flex");
    expect(actions?.className).toContain("gap-1");
  });
});
