import { fromWebHandler, H3, defineEventHandler, handleCors } from "h3";
import { GetHealth, type HealthPayload } from "../application/health/get-health";
import { GetSession } from "../application/auth/get-session";
import { Logout } from "../application/auth/logout";
import { RequestOtp } from "../application/auth/request-otp";
import { EnqueueEmail } from "../application/email/enqueue-email";
import { UpdateTheme } from "../application/auth/update-theme";
import { UpdateProfile } from "../application/auth/update-profile";
import { VerifyOtp } from "../application/auth/verify-otp";
import { CreateTask } from "../application/tasks/create-task";
import { CreateTaskState } from "../application/tasks/create-task-state";
import { DeleteTask } from "../application/tasks/delete-task";
import { DeleteTaskState } from "../application/tasks/delete-task-state";
import { GetTask } from "../application/tasks/get-task";
import { ListCategoriesByType } from "../application/tasks/list-categories-by-type";
import { ListClientsForSelector } from "../application/tasks/list-clients-for-selector";
import { ListClients } from "../application/clients/list-clients";
import { GetClient } from "../application/clients/get-client";
import { CreateClient } from "../application/clients/create-client";
import { UpdateClient } from "../application/clients/update-client";
import { DeleteClient } from "../application/clients/delete-client";
import { ListClientDependencies } from "../application/clients/list-client-dependencies";
import { StartTimer } from "../application/timers/start-timer";
import { StopTimer } from "../application/timers/stop-timer";
import { HeartbeatTimer } from "../application/timers/heartbeat-timer";
import { GetCurrentTimer } from "../application/timers/get-current-timer";
import { ListTimerRuns } from "../application/timers/list-timer-runs";
import { ListIncomes } from "../application/incomes/list-incomes";
import { CreateIncome } from "../application/incomes/create-income";
import { UpdateIncome } from "../application/incomes/update-income";
import { RemoveIncome } from "../application/incomes/remove-income";
import { ListExpenses } from "../application/expenses/list-expenses";
import { CreateExpense } from "../application/expenses/create-expense";
import { UpdateExpense } from "../application/expenses/update-expense";
import { RemoveExpense } from "../application/expenses/remove-expense";
import { ListTransfers } from "../application/transfers/list-transfers";
import { CreateTransfer } from "../application/transfers/create-transfer";
import { UpdateTransfer } from "../application/transfers/update-transfer";
import { RemoveTransfer } from "../application/transfers/remove-transfer";
import { ListApps } from "../application/config/list-apps";
import { ListCurrencies } from "../application/config/list-currencies";
import { CreateCurrency } from "../application/config/create-currency";
import { ListTypes } from "../application/types/list-types";
import { CreateType } from "../application/types/create-type";
import { UpdateType } from "../application/types/update-type";
import { RemoveType } from "../application/types/remove-type";
import { ListCategories } from "../application/categories/list-categories";
import { CreateCategory } from "../application/categories/create-category";
import { UpdateCategory } from "../application/categories/update-category";
import { RemoveCategory } from "../application/categories/remove-category";
import { ListSchedules } from "../application/schedules/list-schedules";
import { CreateSchedule } from "../application/schedules/create-schedule";
import { UpdateSchedule } from "../application/schedules/update-schedule";
import { RemoveSchedule } from "../application/schedules/remove-schedule";
import { ListTaskStates } from "../application/tasks/list-task-states";
import { ListTasks } from "../application/tasks/list-tasks";
import { ListTypesForForm } from "../application/tasks/list-types-for-form";
import { MoveTask } from "../application/tasks/move-task";
import { ReorderTaskStates } from "../application/tasks/reorder-task-states";
import { UpdateTask } from "../application/tasks/update-task";
import { UpdateTaskState } from "../application/tasks/update-task-state";
import type { OtpGenerator } from "../domain/ports/otp-generator";
import type { Telemetry } from "../domain/ports/telemetry";
import type { EmailDispatchTrigger } from "../domain/ports/email-dispatch";
import type { EmailSender } from "../domain/ports/email-sender";
import type {
  EmailQueueMaintenanceRepository,
  EmailQueuePurge,
  EmailQueueRetention,
  EmailQueueStats,
  EmailSendingRepository,
} from "../domain/ports/email-sending-repository";
import { StaticHealthRepository } from "../infrastructure/health/static-health-repository";
import {
  createTelemetry,
  type TelemetryEnv,
} from "../infrastructure/otel/create-telemetry";
import { createDatabase, type Database } from "../infrastructure/kysely/database";
import { KyselyCategoryLookupRepository } from "../infrastructure/kysely/category-lookup-repository";
import { KyselyClientLookupRepository } from "../infrastructure/kysely/client-lookup-repository";
import { KyselyClientRepository } from "../infrastructure/kysely/client-repository";
import { KyselyIncomeRepository } from "../infrastructure/kysely/income-repository";
import { KyselyExpenseRepository } from "../infrastructure/kysely/expense-repository";
import { KyselyTransferRepository } from "../infrastructure/kysely/transfer-repository";
import { KyselyAppRepository } from "../infrastructure/kysely/app-repository";
import { KyselyCurrencyRepository } from "../infrastructure/kysely/currency-repository";
import { KyselyAccountRepository } from "../infrastructure/kysely/account-repository";
import { ListAccounts } from "../application/accounts/list-accounts";
import { CreateAccount } from "../application/accounts/create-account";
import { ListProjects } from "../application/projects/list-projects";
import { GetProject } from "../application/projects/get-project";
import { CreateProject } from "../application/projects/create-project";
import { UpdateProject } from "../application/projects/update-project";
import { ArchiveProject } from "../application/projects/archive-project";
import { RemoveProject } from "../application/projects/remove-project";
import { ReorderProjects } from "../application/projects/reorder-projects";
import { KyselyTypeRepository } from "../infrastructure/kysely/type-repository";
import { KyselyCategoryRepository } from "../infrastructure/kysely/category-repository";
import { KyselyTimerRunRepository } from "../infrastructure/kysely/timer-run-repository";
import { KyselyScheduleRepository } from "../infrastructure/kysely/schedule-repository";
import { KyselyProjectRepository } from "../infrastructure/kysely/project-repository";
import { KyselyEmailSendingRepository } from "../infrastructure/kysely/email-sending-repository";
import { KyselyLoginRepository } from "../infrastructure/kysely/login-repository";
import { KyselySessionRepository } from "../infrastructure/kysely/session-repository";
import { KyselyTaskRepository } from "../infrastructure/kysely/task-repository";
import { KyselyTaskStateRepository } from "../infrastructure/kysely/task-state-repository";
import { KyselyTaskSettingsRepository } from "../infrastructure/kysely/task-settings-repository";
import { KyselyTaskIdentifierAssigner } from "../infrastructure/kysely/task-identifier";
import { KyselyTransactionManager } from "../infrastructure/kysely/transaction-manager";
import { KyselyTypeLookupRepository } from "../infrastructure/kysely/type-lookup-repository";
import { KyselyUserRepository } from "../infrastructure/kysely/user-repository";
import { KyselyUserSeedService } from "../infrastructure/kysely/user-seed-service";
import { createOtpGenerator } from "../infrastructure/crypto/otp-generator";
import { createSecureComparator } from "../infrastructure/crypto/secure-comparator";
import { createTokenHasher } from "../infrastructure/crypto/token-hasher";
import { createIdGenerator } from "../infrastructure/crypto/id-generator";
import { createSystemClock } from "../infrastructure/time/system-clock";
import { OctaneEmailTemplateRenderer } from "../infrastructure/email/octane-email-template-renderer";
import { emailKindPolicy } from "../infrastructure/email/email-kind-policy";
import { createEmailSender } from "../infrastructure/email/create-email-sender";
import { drainEmailSending } from "../infrastructure/email/drain-email-sending";
import { createSesEventsHandler } from "./webhooks/ses-events";
import { createHealthRoute } from "./routes";
import { createRpcHandler } from "./router";

export interface CompositionRoot {
  telemetry: Telemetry;
  getHealth: GetHealth;
  app: H3;
  /** Libera los recursos del proceso: el barrido y el sender de email. */
  close: () => Promise<void>;
}

export interface AppEnv extends TelemetryEnv {
  DATABASE_URL?: string;
  TEST_DATABASE_URL?: string;
  SESSION_COOKIE_SECURE?: string;
  NODE_ENV?: string;
  SMTP_URL?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_SECURE?: string;
  /** La identidad verificada de SES: su presencia elige el adapter de SES. */
  SES_FROM_EMAIL?: string;
  /** La región de SES. */
  AWS_REGION?: string;
  /** El configuration set de SES, si el proyecto tiene uno. */
  SES_CONFIGURATION_SET?: string;
  /** El topic de SNS al que SES publica los eventos. */
  SES_EVENTS_TOPIC_ARN?: string;
  WEB_ORIGINS?: string;
  /**
   * Desactiva el drenaje de la cola de emails: ni el barrido ni el envío bajo
   * demanda. Default: habilitado.
   */
  EMAIL_DRAIN_LOOP_ENABLED?: string;
  /** Cada cuánto corre el barrido (ms). Default: 60000. */
  EMAIL_DRAIN_INTERVAL_MS?: string;
  /**
   * La ventana de retención del CONTENIDO de las filas terminales (ms): el
   * código OTP en claro no sobrevive más que esto. Default: 3600000 (una
   * hora).
   */
  EMAIL_QUEUE_CONTENT_RETENTION_MS?: string;
  /**
   * La ventana de retención de la FILA (ms): una fila terminal se borra
   * después de esto. Default: 2592000000 (treinta días).
   */
  EMAIL_QUEUE_ROW_RETENTION_MS?: string;
}

export interface CompositionRootOverrides {
  otpGenerator?: OtpGenerator;
}

/**
 * El contenido de una fila terminal se limpia después de una hora.
 *
 * El código OTP vive diez minutos (`OTP_TTL_MS`): una hora es seis veces su
 * vida, así que el código en claro no llega a quedarse en la base mientras
 * todavía sirve para algo.
 */
export const DEFAULT_CONTENT_RETENTION_MS = 60 * 60 * 1000;

/**
 * La fila terminal se borra después de treinta días.
 *
 * Es lo que tarda en llegar un evento de entrega de SES y lo que alcanza
 * para el soporte de un envío que salió mal; después, la fila no ocupa.
 */
export const DEFAULT_ROW_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

// Composition root (D4): wiring único. Construye telemetría, repositorios,
// casos de uso y monta GET /health junto con /rpc/** (health + auth).
export function createCompositionRoot(
  env: AppEnv = process.env as AppEnv,
  overrides: CompositionRootOverrides = {},
): CompositionRoot {
  const telemetry = createTelemetry(env);
  const healthRepository = new StaticHealthRepository();
  const getHealth = new GetHealth(healthRepository, telemetry);

  let emailWorker: EmailDrainWorker | undefined;
  let emailSweeper: EmailSweeperHandle | undefined;
  let emailSenderKind: string | undefined;
  let database: Database | undefined;
  let closed = false;
  // Las últimas cifras de la cola que vio el barrido (en memoria: `GET
  // /health` no tiene que tocar la base).
  let latestQueueStats: EmailQueueStats | undefined;

  const app = new H3();

  // CORS de dev: el cliente orpc manda credentials: 'include' (las cookies
  // de la sesión), así que Access-Control-Allow-Origin tiene que ser el
  // origin explícito (no '*') y Access-Control-Allow-Credentials true.
  // Se permite el único frontend de dev (se overridea con WEB_ORIGINS,
  // separado por comas, p. ej. para 127.0.0.1 o CI):
  //   - apps/web (Nuxt) en http://localhost:5175
  // Los puertos 5173 y 5174 eran de las apps retiradas (octane y el SPA Vue)
  // y salieron de la allowlist con ellas.
  // El handler orpc está montado en /rpc/** y usa POST para las procedures,
  // así que el preflight (OPTIONS) tiene que aceptar POST + los headers
  // estándar. En producción, reemplazar los origins por una allowlist
  // revisada.
  const devCors = {
    origin: (
      env.WEB_ORIGINS ?? "http://localhost:5175"
    )
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization"],
  };
  app.use(
    defineEventHandler(async (event) => {
      const corsResponse = await handleCors(event, devCors);
      if (corsResponse) return corsResponse;
    }),
  );

  // `GET /health` responde lo de siempre (no toca la base) más las últimas
  // cifras de la cola que vio el barrido.
  const healthRoute = createHealthRoute(getHealth);
  app.get("/health", async (event) => {
    const payload = (await healthRoute(event)) as HealthPayload;
    return healthPayload(payload, latestQueueStats);
  });

  const databaseUrl = env.DATABASE_URL ?? env.TEST_DATABASE_URL ?? "";
  if (databaseUrl) {
    const db = createDatabase(databaseUrl);
    database = db;
    const clock = createSystemClock();
    const idGenerator = createIdGenerator();
    const otpGenerator = overrides.otpGenerator ?? createOtpGenerator();
    const tokenHasher = createTokenHasher();
    const comparator = createSecureComparator();
    const transactionManager = new KyselyTransactionManager(db);

    const userRepository = new KyselyUserRepository(db);
    const loginRepository = new KyselyLoginRepository(db);
    const sessionRepository = new KyselySessionRepository(db);
    const emailSendingRepository = new KyselyEmailSendingRepository(db);
    const userSeedService = new KyselyUserSeedService({ db, idGenerator });

    // Tasks module repos (PR-C).
    // KyselyAttachmentRepository NO se instancia acá: stub de Fase 2.
    // El gate `__attachment-not-in-composition.test.ts` rompe si lo cableamos.
    const taskRepository = new KyselyTaskRepository(db);
    const taskStateRepository = new KyselyTaskStateRepository(db);
    // El reparto del número y el identificador de las tasks (S6/S6b).
    const taskSettingsRepository = new KyselyTaskSettingsRepository(db);
    const taskIdentifierAssigner = new KyselyTaskIdentifierAssigner({
      db,
      taskSettingsRepository,
    });
    const clientLookupRepository = new KyselyClientLookupRepository(db);
    const clientRepository = new KyselyClientRepository(db);
    const incomeRepository = new KyselyIncomeRepository(db);
    const currencyRepository = new KyselyCurrencyRepository(db);
    const accountRepository = new KyselyAccountRepository(db);
    const typeLookupRepository = new KyselyTypeLookupRepository(db);
    const categoryLookupRepository = new KyselyCategoryLookupRepository(db);

    const emailTemplateRenderer = new OctaneEmailTemplateRenderer();

    // El encolado genérico: el kind elige la plantilla y la política, así
    // que agregar un kind no toca la cola, el worker ni el transporte (S5).
    const enqueueEmail = new EnqueueEmail({
      clock,
      idGenerator,
      emailSendingRepository,
      emailTemplateRenderer,
      policyFor: emailKindPolicy,
    });

    // Un sender por proceso (S2): se construye una vez y el drenaje lo
    // reutiliza en cada corrida.
    try {
      const sender = createEmailSender({
        SMTP_URL: env.SMTP_URL,
        SMTP_HOST: env.SMTP_HOST,
        SMTP_PORT: env.SMTP_PORT,
        SMTP_USER: env.SMTP_USER,
        SMTP_PASS: env.SMTP_PASS,
        SMTP_SECURE: env.SMTP_SECURE,
        SES_FROM_EMAIL: env.SES_FROM_EMAIL,
        AWS_REGION: env.AWS_REGION,
        SES_CONFIGURATION_SET: env.SES_CONFIGURATION_SET,
      });
      emailSenderKind = sender.kind;
      emailWorker = new EmailDrainWorker({
        repository: emailSendingRepository,
        sender,
        senderKind: sender.kind,
        limit: 100,
      });
    } catch (error) {
      // Un SMTP mal configurado no tumba el arranque: la cola sigue
      // esperando y el error queda a la vista.
      console.error(
        "[email-drain] no se pudo construir el sender de email:",
        error,
      );
    }

    // El drenaje queda apagado en los tests: comparte la base con las
    // suites de integración y las dos escriben a la vez.
    const emailDrainEnabled =
      (env.NODE_ENV ?? process.env.NODE_ENV) !== "test" &&
      env.EMAIL_DRAIN_LOOP_ENABLED !== "false";

    const requestOtp = new RequestOtp({
      clock,
      idGenerator,
      otpGenerator,
      loginRepository,
      enqueueEmail,
      transactionManager,
      emailDispatchTrigger: emailDrainEnabled ? emailWorker : undefined,
    });
    const verifyOtp = new VerifyOtp({
      clock,
      idGenerator,
      loginRepository,
      sessionRepository,
      userRepository,
      userSeedService,
      comparator,
      tokenHasher,
      transactionManager,
    });
    const getSession = new GetSession({
      clock,
      sessionRepository,
      userRepository,
      tokenHasher,
    });
    const logout = new Logout({ clock, sessionRepository, tokenHasher });
    const updateTheme = new UpdateTheme({
      clock,
      sessionRepository,
      userRepository,
      tokenHasher,
    });
    const updateProfile = new UpdateProfile({
      clock,
      sessionRepository,
      userRepository,
      tokenHasher,
    });

    // Tasks use cases (PR-C)
    const listTasks = new ListTasks({ taskRepository });
    const getTask = new GetTask({ taskRepository });
    const createTask = new CreateTask({
      taskRepository,
      taskStateRepository,
      idGenerator,
      clock,
      // El reparto del número y el insert de la task son la misma
      // transacción (S6).
      transactionManager,
      taskIdentifierAssigner,
    });
    const updateTask = new UpdateTask({ taskRepository });
    const moveTask = new MoveTask({
      taskRepository,
      taskStateRepository,
      transactionManager,
      telemetry,
    });
    const deleteTask = new DeleteTask({ taskRepository });
    const listTaskStates = new ListTaskStates({ taskStateRepository });
    const createTaskState = new CreateTaskState({
      taskStateRepository,
      idGenerator,
      clock,
    });
    const updateTaskState = new UpdateTaskState({ taskStateRepository });
    const deleteTaskState = new DeleteTaskState({ taskStateRepository });
    const reorderTaskStates = new ReorderTaskStates({
      taskStateRepository,
      transactionManager,
    });
    const listClients = new ListClients({ clientLookupRepository });
    const getClient = new GetClient({ clientRepository });
    const createClient = new CreateClient({ clientRepository });
    const updateClient = new UpdateClient({ clientRepository });
    const deleteClient = new DeleteClient({ clientRepository });
    const listClientDependencies = new ListClientDependencies({
      taskRepository,
    });
    const listIncomes = new ListIncomes({ incomeRepository });
    const createIncomeUseCase = new CreateIncome({ incomeRepository, accountRepository, currencyRepository, clientRepository });
    const updateIncomeUseCase = new UpdateIncome({ incomeRepository, accountRepository, currencyRepository, clientRepository });
    const removeIncomeUseCase = new RemoveIncome({ incomeRepository });
    const expenseRepository = new KyselyExpenseRepository(db);
    const transferRepository = new KyselyTransferRepository(db);
    const scheduleRepository = new KyselyScheduleRepository(db);
    const appRepository = new KyselyAppRepository(db);
    const typeRepository = new KyselyTypeRepository(db);
    const categoryRepository = new KyselyCategoryRepository(db);
    const projectRepository = new KyselyProjectRepository(db);
    const timerRunRepository = new KyselyTimerRunRepository(db);
    const listExpenses = new ListExpenses({ expenseRepository });
    const createExpenseUseCase = new CreateExpense({ expenseRepository, accountRepository, currencyRepository, clientRepository });
    const updateExpenseUseCase = new UpdateExpense({ expenseRepository, accountRepository, currencyRepository, clientRepository });
    const removeExpenseUseCase = new RemoveExpense({ expenseRepository });
    const listTransfers = new ListTransfers({ transferRepository });
    const createTransferUseCase = new CreateTransfer({ transferRepository, accountRepository, currencyRepository });
    const updateTransferUseCase = new UpdateTransfer({ transferRepository, accountRepository, currencyRepository });
    const removeTransferUseCase = new RemoveTransfer({ transferRepository });
    const listSchedules = new ListSchedules({ scheduleRepository });
    const createScheduleUseCase = new CreateSchedule({ scheduleRepository });
    const updateScheduleUseCase = new UpdateSchedule({ scheduleRepository });
    const removeScheduleUseCase = new RemoveSchedule({ scheduleRepository });
    const listApps = new ListApps({ appRepository });
    const listCurrencies = new ListCurrencies({ currencyRepository });
    const createCurrency = new CreateCurrency({ currencyRepository });
    const listAccounts = new ListAccounts({ accountRepository });
    const createAccount = new CreateAccount({
      accountRepository,
      currencyRepository,
    });
    const listTypes = new ListTypes({ typeRepository });
    const createType = new CreateType({ typeRepository });
    const updateType = new UpdateType({ typeRepository });
    const removeType = new RemoveType({ typeRepository });
    const listCategories = new ListCategories({ categoryRepository });
    const createCategory = new CreateCategory({
      categoryRepository,
      typeRepository,
    });
    const updateCategory = new UpdateCategory({
      categoryRepository,
      typeRepository,
    });
    const removeCategory = new RemoveCategory({ categoryRepository });
    const listProjects = new ListProjects({ projectRepository });
    const getProject = new GetProject({ projectRepository });
    const createProject = new CreateProject({ projectRepository });
    const updateProject = new UpdateProject({ projectRepository });
    const archiveProject = new ArchiveProject({ projectRepository });
    const removeProject = new RemoveProject({ projectRepository });
    const reorderProjects = new ReorderProjects({
      projectRepository,
      transactionManager,
    });
    const startTimer = new StartTimer({
      timerRunRepository,
      transactionManager,
    });
    const stopTimer = new StopTimer({ timerRunRepository });
    const heartbeatTimer = new HeartbeatTimer({ timerRunRepository });
    const getCurrentTimer = new GetCurrentTimer({ timerRunRepository });
    const listTimerRuns = new ListTimerRuns({ timerRunRepository });
    const listClientsForSelector = new ListClientsForSelector({
      clientLookupRepository,
    });
    const listTypesForForm = new ListTypesForForm({
      typeLookupRepository,
    });
    const listCategoriesByType = new ListCategoriesByType({
      categoryLookupRepository,
    });

    const rpcHandler = createRpcHandler({
      listClients,
      getClient,
      createClient,
      updateClient,
      deleteClient,
      listClientDependencies,
      listIncomes,
      createIncome: createIncomeUseCase,
      updateIncome: updateIncomeUseCase,
      removeIncome: removeIncomeUseCase,
      listExpenses,
      createExpense: createExpenseUseCase,
      updateExpense: updateExpenseUseCase,
      removeExpense: removeExpenseUseCase,
      listTransfers,
      createTransfer: createTransferUseCase,
      updateTransfer: updateTransferUseCase,
      removeTransfer: removeTransferUseCase,
      listSchedules,
      createSchedule: createScheduleUseCase,
      updateSchedule: updateScheduleUseCase,
      removeSchedule: removeScheduleUseCase,
      getHealth,
      requestOtp,
      verifyOtp,
      getSession,
      logout,
      updateTheme,
      updateProfile,
      listTasks,
      getTask,
      createTask,
      updateTask,
      moveTask,
      deleteTask,
      listTaskStates,
      createTaskState,
      updateTaskState,
      deleteTaskState,
      reorderTaskStates,
      listClientsForSelector,
      listTypesForForm,
      listCategoriesByType,
      listApps,
      listCurrencies,
      createCurrency,
      listAccounts,
      createAccount,
      listTypes,
      createType,
      updateType,
      removeType,
      listCategories,
      createCategory,
      updateCategory,
      removeCategory,
      listProjects,
      getProject,
      createProject,
      updateProject,
      archiveProject,
      removeProject,
      reorderProjects,
      startTimer,
      stopTimer,
      heartbeatTimer,
      getCurrentTimer,
      listTimerRuns,
    });
    app.all("/rpc/**", (event) => rpcHandler(event));

    // El endpoint público que recibe los eventos que SES publica: solo
    // registra lo que reportó el proveedor. Sin topic configurado no se
    // monta: con la firma como único guardia, cualquier topic firmado por
    // AWS valdría.
    const eventsTopicArn = env.SES_EVENTS_TOPIC_ARN?.trim();
    if (eventsTopicArn) {
      app.post(
        "/webhooks/ses",
        createSesEventsHandler({
          recorder: emailSendingRepository,
          expectedTopicArn: eventsTopicArn,
        }),
      );
    } else {
      console.warn(
        "[webhooks/ses] el endpoint no se monta: falta SES_EVENTS_TOPIC_ARN",
      );
    }

    // El barrido periódico: libera los leases vencidos, recupera lo que el
    // camino rápido no vio y purga la cola. Dispara una vez al boot.
    if (emailDrainEnabled && emailWorker) {
      const intervalMs = parseDrainIntervalMs(env.EMAIL_DRAIN_INTERVAL_MS);
      const contentTtlMs = parseRetentionMs(
        env.EMAIL_QUEUE_CONTENT_RETENTION_MS,
        DEFAULT_CONTENT_RETENTION_MS,
      );
      const retention: EmailQueueRetention = {
        contentTtlMs,
        // La fila no se borra antes de que su contenido se limpie.
        rowTtlMs: Math.max(
          parseRetentionMs(
            env.EMAIL_QUEUE_ROW_RETENTION_MS,
            DEFAULT_ROW_RETENTION_MS,
          ),
          contentTtlMs,
        ),
      };
      emailSweeper = startEmailSweeper(emailWorker, {
        intervalMs,
        onSweep: async () => {
          const { stats } = await runEmailQueueRetention({
            repository: emailSendingRepository,
            retention,
          });
          latestQueueStats = stats;
        },
      });
      console.log(
        `[email-drain] sweeper started (interval=${intervalMs}ms, sender=${emailSenderKind ?? "?"}, contentTtlMs=${retention.contentTtlMs}, rowTtlMs=${retention.rowTtlMs})`,
      );
    }
  } else {
    // Sin base de datos solo /health está disponible; /rpc responde 503.
    app.all(
      "/rpc/**",
      () =>
        new Response(JSON.stringify({ error: "Database not configured" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        }),
    );
  }

  return {
    telemetry,
    getHealth,
    app,
    close: async () => {
      // El cierre puede llegar dos veces (el hook y la señal): el pool de
      // Postgres no aguanta dos `end()`.
      if (closed) return;
      closed = true;
      emailSweeper?.stop();
      await emailWorker?.close();
      // El pool tiene conexiones abiertas: sin soltarlo el proceso no
      // termina de apagarse.
      await database?.destroy();
    },
  };
}

// Handler fetch de la app completa (usado por el smoke test y por nitro).
export function createAppFetch(
  env: AppEnv = process.env as AppEnv,
  overrides: CompositionRootOverrides = {},
): (request: Request) => Promise<Response> {
  const { app } = createCompositionRoot(env, overrides);
  return async (request: Request) => app.fetch(request);
}

/**
 * El root del proceso vive en `globalThis`: el plugin de nitro y el handler
 * pueden quedar en instancias distintas del módulo (el dev y el build los
 * empaquetan por separado) y los dos tienen que cerrar el MISMO sender.
 */
interface ProcessRegistry {
  __crmHomeCompositionRoot?: CompositionRoot;
}

function processRegistry(): ProcessRegistry {
  return globalThis as typeof globalThis & ProcessRegistry;
}

/**
 * El root del proceso, armado la primera vez que se necesita.
 *
 * NO se arma al importar el módulo: importar no abre un pool de Postgres.
 * Lo arman el plugin de nitro (al arrancar el runtime) y el handler (al
 * llegar la primera petición).
 */
export function ensureProcessRoot(): CompositionRoot {
  const registry = processRegistry();
  if (!registry.__crmHomeCompositionRoot) {
    registry.__crmHomeCompositionRoot = createCompositionRoot();
  }
  return registry.__crmHomeCompositionRoot;
}

// Entry para nitro (nitro.config.ts apunta aquí con route "/**").
const fetchHandler = async (request: Request) =>
  ensureProcessRoot().app.fetch(request);
export default fromWebHandler(fetchHandler);
/**
 * Cierra los recursos del proceso (el barrido y el sender de email). Lo
 * llama el plugin de nitro cuando el runtime apaga.
 */
export async function closeProcessResources(): Promise<void> {
  await processRegistry().__crmHomeCompositionRoot?.close();
}

/**
 * La forma del runtime que hace falta para instalar el apagado. Es
 * estructural a propósito: el `NitroApp` de nitro no se puede escribir aquí
 * sin arrastrar sus tipos.
 */
export interface ShutdownHost {
  hooks: {
    hook(name: string, fn: () => void): () => void;
  };
}

/** Cuánto se espera al cierre antes de salir igual (ms). */
export const SHUTDOWN_TIMEOUT_MS = 5_000;

/**
 * Cierra los recursos y sale, con un timeout por delante.
 *
 * El cierre puede quedarse colgado (una consulta que no vuelve, un pool que
 * no responde): sin timeout el proceso no termina nunca y el contenedor
 * termina por SIGKILL. Con el timeout, el proceso sale igual.
 */
export async function shutdownProcess(
  close: () => Promise<void>,
  exit: (code: number) => void = (code) => process.exit(code),
  timeoutMs: number = SHUTDOWN_TIMEOUT_MS,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
    // El timeout no tiene que mantener vivo al proceso: si el cierre
    // terminó, el proceso sale solo.
    (timer as unknown as { unref?: () => void }).unref?.();
  });

  try {
    await Promise.race([close().catch(() => undefined), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  exit(0);
}

/**
 * Instala el apagado y devuelve la función que lo deshace (para los tests).
 *
 * El hook "close" de nitro es lo que llama el runtime en dev, pero el preset
 * bun no lo llama al recibir una señal, y las señales son justo como se apaga
 * el contenedor: por eso el cierre sale de las dos.
 */
export function installShutdownHandlers(
  nitroApp: ShutdownHost,
  close: () => Promise<void> = closeProcessResources,
): () => void {
  nitroApp.hooks.hook("close", () => close());

  const handlers = {
    SIGINT: () => {
      void shutdownProcess(close);
    },
    SIGTERM: () => {
      void shutdownProcess(close);
    },
  };

  process.once("SIGINT", handlers.SIGINT);
  process.once("SIGTERM", handlers.SIGTERM);

  return () => {
    process.removeListener("SIGINT", handlers.SIGINT);
    process.removeListener("SIGTERM", handlers.SIGTERM);
  };
}

// Descripción del transporte para logs: sin userinfo (la contraseña vive
// en SMTP_URL) y sin el valor crudo si no parece un host parseable.
export function describeSmtpTarget(target: string | undefined): string {
  if (!target) return "console-fallback";
  const withoutUserinfo = target.replace(/^[^@]*@/, "");
  try {
    const parsed = new URL(
      withoutUserinfo.includes("://")
        ? withoutUserinfo
        : `smtp://${withoutUserinfo}`,
    );
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return "configurado (target no parseable)";
  }
}

/**
 * Logger del drenaje. Solo recibe ids y contadores: nunca `to`, `subject` ni
 * `body` (PRD §9).
 */
export interface EmailDrainLogger {
  info: (message: string, context?: Record<string, unknown>) => void;
  error: (message: string, context?: Record<string, unknown>) => void;
}

export interface EmailDrainWorkerDeps {
  repository: EmailSendingRepository;
  sender: EmailSender;
  /** Presupuesto de filas de la corrida (100, en lotes de 20). */
  limit?: number;
  /** Adapter activo, para el log del drenaje. */
  senderKind?: string;
  logger?: EmailDrainLogger;
}

/**
 * Un trigger que llega durante un drenaje no abre un segundo: marca que hay
 * trabajo y el drenaje en curso vuelve a mirar cuando termina (S1).
 */
export class EmailDrainWorker implements EmailDispatchTrigger {
  private inFlight = false;
  private pending = false;
  private readonly logger: EmailDrainLogger;

  constructor(private readonly deps: EmailDrainWorkerDeps) {
    this.logger = deps.logger ?? console;
  }

  request(): void {
    this.pending = true;
    if (this.inFlight) return;
    void this.drainLoop();
  }

  /** Cierra el sender: libera el transporter SMTP y su pool de conexiones. */
  async close(): Promise<void> {
    await this.deps.sender.close?.();
  }

  private async drainLoop(): Promise<void> {
    this.inFlight = true;
    try {
      for (;;) {
        this.pending = false;
        try {
          await this.runDrain();
        } catch (error) {
          this.logger.error("[email-drain] drain failed", {
            errorName: error instanceof Error ? error.name : typeof error,
          });
        }
        // Sin `await` entre el check y el reinicio: nadie puede colarse en
        // el medio y perder un trigger.
        if (!this.pending) break;
      }
    } finally {
      this.inFlight = false;
    }
  }

  private async runDrain(): Promise<void> {
    const result = await drainEmailSending({
      repository: this.deps.repository,
      sender: this.deps.sender,
      limit: this.deps.limit ?? 100,
    });
    if (result.processed > 0) {
      this.logger.info(
        `[email-drain] drained processed=${result.processed} sent=${result.sent} failed=${result.failed} pending=${result.pending} sender=${this.deps.senderKind ?? "?"}`,
      );
    }
  }
}

export interface EmailSweeperOptions {
  /** Cada cuánto se pide un drenaje (ms). */
  intervalMs: number;
  /**
   * La pasada de mantenimiento que corre en cada barrido (la retención).
   * Si falla, el drenaje sigue: la retención no es lo que manda el email.
   */
  onSweep?: () => void | Promise<void>;
  logger?: EmailDrainLogger;
}

export interface EmailSweeperHandle {
  /** Detiene el barrido. */
  stop(): void;
}

/**
 * Barrido periódico: libera los leases vencidos y recupera lo que el camino
 * rápido no vio. Dispara una vez al boot.
 */
export function startEmailSweeper(
  trigger: EmailDispatchTrigger,
  options: EmailSweeperOptions,
): EmailSweeperHandle {
  const logger = options.logger ?? console;

  // El barrido pide un drenaje al boot: lo que quedó esperando no espera al
  // primer tick. La retención sigue en paralelo.
  trigger.request();
  void sweepOnce();

  const timer = setInterval(() => {
    void sweepOnce();
    trigger.request();
  }, options.intervalMs);

  async function sweepOnce(): Promise<void> {
    try {
      await options.onSweep?.();
    } catch (error) {
      logger.error("[email-drain] la retencion de la cola fallo", {
        errorName: error instanceof Error ? error.name : typeof error,
      });
    }
  }

  return {
    stop: () => clearInterval(timer),
  };
}

/**
 * Cada cuánto corre el barrido. Un valor no numérico o no positivo cae al
 * default: `setInterval` con NaN o con 0 golpearía la base en modo martillo.
 */
export function parseDrainIntervalMs(value: string | undefined): number {
  return parsePositiveMs(value, 60_000);
}

/**
 * Una ventana de retención, en ms. Un valor no numérico o no positivo cae al
 * default: una ventana de cero vaciaría la cola en cada barrido.
 */
export function parseRetentionMs(
  value: string | undefined,
  fallback: number,
): number {
  return parsePositiveMs(value, fallback);
}

/** Los milisegundos de un valor de entorno: solo si son un número positivo. */
function parsePositiveMs(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return value && Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface EmailQueueRetentionDeps {
  repository: EmailQueueMaintenanceRepository;
  retention: EmailQueueRetention;
  logger?: EmailDrainLogger;
}

/**
 * La pasada de retención y las cifras de la cola.
 *
 * Es lo que corre en el barrido: borra el contenido viejo de las filas
 * terminales, borra las filas viejas y deja en el log cuánto lleva alguien
 * esperando su código.
 *
 * El log solo lleva contadores: nunca `to`, `subject` ni `body` (PRD §9).
 */
export async function runEmailQueueRetention(
  deps: EmailQueueRetentionDeps,
): Promise<{ purge: EmailQueuePurge; stats: EmailQueueStats }> {
  const logger = deps.logger ?? console;
  const purge = await deps.repository.purgeExpired(deps.retention);
  const stats = await deps.repository.queueStats();
  logger.info(
    `[email-drain] queue oldestClaimableAgeMs=${stats.oldestClaimableAgeMs} pending=${stats.pending} processing=${stats.processing} failed=${stats.failed} cleared=${purge.cleared} deleted=${purge.deleted}`,
  );
  return { purge, stats };
}

/**
 * El payload de `GET /health`: lo de siempre más las últimas cifras de la
 * cola que vio el barrido.
 *
 * Las cifras vienen del barrido (en memoria), no de la base: `GET /health`
 * hoy no toca la base y tiene que seguir respondiendo 200 aunque postgres no
 * esté levantado.
 */
export function healthPayload(
  health: HealthPayload,
  queue?: EmailQueueStats,
): HealthPayload & { emailQueue?: EmailQueueStats } {
  return queue ? { ...health, emailQueue: queue } : health;
}
