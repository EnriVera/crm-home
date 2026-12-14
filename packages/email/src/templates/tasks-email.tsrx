import { Text } from "@octanejs/email";
import EmailLayout from "./layout.tsrx";

export interface TasksEmailProps {
  taskTitle: string;
  projectName?: string;
  dueDate?: string;
  note?: string;
}

export default function TasksEmail({
  taskTitle,
  projectName,
  dueDate,
  note,
}: TasksEmailProps) {
  return (
    <EmailLayout title="Tus tareas">
      <Text style={{ fontSize: "16px", marginBottom: "16px" }}>
        Tenés una tarea pendiente:
      </Text>
      <Text style={{ fontSize: "20px", fontWeight: "bold", marginBottom: "16px" }}>
        {taskTitle}
      </Text>
      {projectName ? (
        <Text style={{ fontSize: "14px", color: "#666666", marginBottom: "8px" }}>
          {`Proyecto: ${projectName}`}
        </Text>
      ) : null}
      {dueDate ? (
        <Text style={{ fontSize: "14px", color: "#666666", marginBottom: "8px" }}>
          {`Vence: ${dueDate}`}
        </Text>
      ) : null}
      {note ? (
        <Text style={{ fontSize: "14px", color: "#666666", marginBottom: "8px" }}>
          {note}
        </Text>
      ) : null}
    </EmailLayout>
  );
}
