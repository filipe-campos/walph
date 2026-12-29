import { defineMessages, plural } from '../define'

// The remote web app (apps/web): pairing, desktops, workspaces, sessions and settings. The conversation itself reuses
// the `claude` namespace through the shared UI.
export const web = defineMessages({
  'pt-BR': {
    nav: {
      back: 'Voltar',
      settings: 'Configurações',
      menu: 'Ações da sessão'
    },
    connection: {
      connecting: 'Conectando ao servidor…',
      offline: 'Sem conexão com o servidor. Reconectando…'
    },
    pair: {
      title: 'Parear este navegador',
      intro: 'Digite o código que o Walph mostra no computador ou abra o link do QR code.',
      codeLabel: 'Código de pareamento',
      codeHint: 'No Walph do computador: Configurações, Acesso remoto, Gerar código.',
      deviceLabel: 'Nome deste dispositivo',
      submit: 'Parear',
      submitting: 'Pareando…',
      errors: {
        invalidCode: 'O código precisa ter 8 caracteres (letras e números).',
        rejected: 'Código inválido, expirado ou já usado. Gere outro no computador.',
        rateLimited: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.',
        network: 'Não foi possível falar com o servidor. Verifique a conexão.',
        generic: (status: number) => `Não foi possível parear (erro ${status}).`
      }
    },
    home: {
      title: 'Computadores',
      emptyTitle: 'Nenhum computador registrado',
      emptyText: 'Registre um computador em Acesso remoto, nas configurações do Walph, para vê-lo aqui.',
      online: 'Online',
      offline: 'Offline',
      lastSeen: (relative: string) => `Visto ${relative}`,
      lastSeenOn: (date: string) => `Visto em ${date}`,
      neverSeen: 'Nunca conectado',
      loading: 'Carregando workspaces…',
      loadFailed: 'Não foi possível carregar os workspaces.',
      offlineNote: 'O computador está offline. Os workspaces voltam quando ele reconectar.',
      noWorkspaces: 'Nenhum workspace aberto neste computador.',
      dormant: 'Em repouso',
      sessions: (n: number) => plural(n, '1 sessão', `${n} sessões`),
      unread: (n: number) => plural(n, '1 não lida', `${n} não lidas`),
      pending: (n: number) => plural(n, '1 pedido pendente', `${n} pedidos pendentes`)
    },
    notifyBanner: {
      title: 'Receber notificações?',
      text: 'Saiba quando o Claude terminar, perguntar ou falhar, mesmo com o app fechado.',
      enable: 'Ativar',
      later: 'Agora não'
    },
    workspace: {
      newSession: 'Nova sessão',
      opening: 'Abrindo…',
      live: 'Sessões abertas',
      previous: 'Sessões anteriores',
      noLive: 'Nenhuma sessão aberta neste workspace.',
      noPrevious: 'Nenhuma sessão anterior.',
      loadFailed: 'Não foi possível carregar as sessões anteriores.',
      gone: 'Este workspace não está mais aberto no computador.',
      backHome: 'Voltar aos computadores',
      favorite: 'Favoritar',
      unfavorite: 'Remover dos favoritos',
      resume: (title: string) => `Retomar ${title}`
    },
    conversation: {
      untitled: 'Sessão',
      loading: 'Abrindo a sessão…',
      loadFailed: 'Não foi possível abrir esta sessão.',
      desktopOffline: 'O computador está offline. A sessão continua quando ele voltar.',
      gone: 'Esta sessão não está mais aberta no computador.',
      goToWorkspace: 'Ver sessões do workspace',
      loadEarlier: 'Carregar mensagens anteriores',
      loadingEarlier: 'Carregando…',
      stale: 'Não foi possível atualizar esta sessão. Tentando de novo…',
      ended: 'A sessão foi encerrada no computador.',
      menu: {
        rename: 'Renomear',
        favorite: 'Favoritar',
        unfavorite: 'Remover dos favoritos',
        usage: 'Uso do plano',
        close: 'Fechar sessão',
        newSession: 'Nova sessão'
      },
      renameTitle: 'Renomear sessão',
      renameLabel: 'Título da sessão',
      renameHint: 'Deixe vazio para voltar ao título automático.',
      closeTitle: 'Fechar esta sessão?',
      closeText: 'A sessão fecha no computador. Você pode retomá-la depois em "Sessões anteriores".',
      closeAction: 'Fechar sessão',
      clearFailed: (reason: string) => `Não foi possível abrir uma nova sessão agora.${reason ? ` ${reason}` : ''}`
    },
    prompt: {
      label: 'Mensagem para o Claude',
      placeholder: 'Pergunte ao Claude… (/ comandos)',
      placeholderWorking: 'Escreva para enfileirar…',
      placeholderLoading: 'A sessão está iniciando… você já pode escrever',
      placeholderOffline: 'O computador está offline',
      camera: 'Tirar foto',
      gallery: 'Anexar imagem',
      commands: 'Comandos',
      commandsTitle: 'Comandos (/)',
      suggestion: 'Usar a sugestão',
      suggestionLabel: (text: string) => `Usar a sugestão: ${text}`,
      imageFailed: (name: string) => `Não foi possível ler a imagem "${name}".`,
      autoContext: 'Editor',
      autoContextOn: 'O arquivo e a seleção abertos no editor do computador vão junto com a mensagem',
      autoContextOff: 'Sem o contexto do editor do computador',
      mention: 'Mencionar arquivo',
      mentionTitle: 'Arquivos (@)'
    },
    login: {
      title: 'Entrar no Claude',
      intro: 'O login roda no computador, mas você conclui aqui: abra a página, entre e cole o código que ela mostrar.',
      method: 'Como entrar',
      methods: { claudeai: 'Conta Claude', console: 'Console da Anthropic', sso: 'SSO' },
      methodHints: {
        claudeai: 'Assinatura Pro, Max, Team ou Enterprise',
        console: 'Cobrança pelo uso da API',
        sso: 'Login único da sua empresa'
      },
      email: 'E-mail da empresa',
      emailPlaceholder: 'voce@empresa.com',
      start: 'Continuar',
      starting: 'Preparando o login…',
      stepOpen: '1. Abra a página e entre com a sua conta.',
      stepPaste: '2. Copie o código que a página mostrar e cole abaixo.',
      openPage: 'Abrir a página de login',
      copyLink: 'Copiar link',
      codeLabel: 'Código de login',
      codePlaceholder: 'Cole o código aqui',
      submit: 'Entrar',
      submitting: 'Entrando…',
      notSignedIn: 'O computador ainda não está conectado. Confira o código e tente de novo.',
      doneTitle: 'Tudo certo'
    },
    favorites: {
      edit: 'Editar favoritos',
      done: 'Concluir edição',
      earlier: (name: string) => `Mover /${name} para antes`,
      later: (name: string) => `Mover /${name} para depois`
    },
    settings: {
      title: 'Configurações',
      language: {
        label: 'Idioma',
        system: 'Sistema'
      },
      theme: {
        label: 'Tema',
        system: 'Sistema',
        dark: 'Escuro',
        light: 'Claro'
      },
      notifications: {
        label: 'Notificações',
        description: 'Avisa quando o Claude termina, pergunta ou falha, mesmo com o app fechado.',
        denied: 'Bloqueadas no navegador. Libere nas configurações do site e tente de novo.',
        unsupported: 'Este navegador não oferece notificações push.',
        unsupportedIos: 'No iPhone ou iPad, adicione o Walph à Tela de Início para receber notificações.',
        noWorker: 'As notificações só funcionam na versão publicada do app.',
        enableFailed: 'Não foi possível ativar as notificações.',
        disableFailed: 'Não foi possível desativar as notificações.'
      },
      device: {
        label: 'Este dispositivo'
      },
      devices: {
        title: 'Dispositivos pareados',
        thisOne: 'Este dispositivo',
        online: 'Online',
        lastSeen: (relative: string) => `Visto ${relative}`,
        lastSeenOn: (date: string) => `Visto em ${date}`,
        neverSeen: 'Nunca conectado',
        pushOn: 'Notificações ativas',
        revoke: 'Revogar',
        revokeTitle: (name: string) => `Revogar "${name}"?`,
        revokeText: 'O dispositivo perde o acesso na hora.',
        loadFailed: 'Não foi possível carregar os dispositivos.',
        revokeFailed: 'Não foi possível revogar o dispositivo.'
      },
      signOut: {
        label: 'Sair deste dispositivo',
        description: 'Remove este navegador dos dispositivos pareados. Um novo código será necessário.',
        title: 'Sair deste dispositivo?',
        text: 'Você precisará de um novo código para parear de novo.',
        action: 'Sair'
      }
    },
    toasts: {
      dismiss: 'Dispensar aviso'
    },
    errors: {
      desktopOffline: 'O computador está offline.',
      timeout: 'O computador não respondeu a tempo.',
      generic: 'Algo deu errado. Tente de novo.'
    }
  },
  en: {
    nav: {
      back: 'Back',
      settings: 'Settings',
      menu: 'Session actions'
    },
    connection: {
      connecting: 'Connecting to the server…',
      offline: 'No connection to the server. Reconnecting…'
    },
    pair: {
      title: 'Pair This Browser',
      intro: 'Type the code Walph shows on your computer, or open the QR code link.',
      codeLabel: 'Pairing code',
      codeHint: 'In Walph on the computer: Settings, Remote access, Generate code.',
      deviceLabel: 'Name of this device',
      submit: 'Pair',
      submitting: 'Pairing…',
      errors: {
        invalidCode: 'The code needs 8 characters (letters and numbers).',
        rejected: 'The code is invalid, expired or already used. Generate another one on the computer.',
        rateLimited: 'Too many attempts. Wait a few minutes and try again.',
        network: 'Could not reach the server. Check your connection.',
        generic: (status: number) => `Could not pair (error ${status}).`
      }
    },
    home: {
      title: 'Computers',
      emptyTitle: 'No computer registered',
      emptyText: 'Register a computer under Remote access in the Walph settings to see it here.',
      online: 'Online',
      offline: 'Offline',
      lastSeen: (relative: string) => `Seen ${relative}`,
      lastSeenOn: (date: string) => `Seen on ${date}`,
      neverSeen: 'Never connected',
      loading: 'Loading workspaces…',
      loadFailed: 'Could not load the workspaces.',
      offlineNote: 'The computer is offline. Its workspaces come back when it reconnects.',
      noWorkspaces: 'No workspace is open on this computer.',
      dormant: 'Idle',
      sessions: (n: number) => plural(n, '1 session', `${n} sessions`),
      unread: (n: number) => plural(n, '1 unread', `${n} unread`),
      pending: (n: number) => plural(n, '1 pending request', `${n} pending requests`)
    },
    notifyBanner: {
      title: 'Get notifications?',
      text: 'Know when Claude finishes, asks or fails, even with the app closed.',
      enable: 'Turn On',
      later: 'Not Now'
    },
    workspace: {
      newSession: 'New Session',
      opening: 'Opening…',
      live: 'Open sessions',
      previous: 'Previous sessions',
      noLive: 'No session is open in this workspace.',
      noPrevious: 'No previous sessions.',
      loadFailed: 'Could not load the previous sessions.',
      gone: 'This workspace is no longer open on the computer.',
      backHome: 'Back to the computers',
      favorite: 'Favorite',
      unfavorite: 'Remove from favorites',
      resume: (title: string) => `Resume ${title}`
    },
    conversation: {
      untitled: 'Session',
      loading: 'Opening the session…',
      loadFailed: 'Could not open this session.',
      desktopOffline: 'The computer is offline. The session continues when it is back.',
      gone: 'This session is no longer open on the computer.',
      goToWorkspace: 'See the workspace sessions',
      loadEarlier: 'Load earlier messages',
      loadingEarlier: 'Loading…',
      stale: 'Could not refresh this session. Trying again…',
      ended: 'The session was ended on the computer.',
      menu: {
        rename: 'Rename',
        favorite: 'Favorite',
        unfavorite: 'Remove from favorites',
        usage: 'Plan usage',
        close: 'Close session',
        newSession: 'New session'
      },
      renameTitle: 'Rename Session',
      renameLabel: 'Session title',
      renameHint: 'Leave it empty to go back to the automatic title.',
      closeTitle: 'Close this session?',
      closeText: 'The session closes on the computer. You can resume it later from "Previous sessions".',
      closeAction: 'Close Session',
      clearFailed: (reason: string) => `Could not open a new session right now.${reason ? ` ${reason}` : ''}`
    },
    prompt: {
      label: 'Message for Claude',
      placeholder: 'Ask Claude… (/ commands)',
      placeholderWorking: 'Type to queue…',
      placeholderLoading: 'The session is starting… you can already type',
      placeholderOffline: 'The computer is offline',
      camera: 'Take a photo',
      gallery: 'Attach an image',
      commands: 'Commands',
      commandsTitle: 'Commands (/)',
      suggestion: 'Use the suggestion',
      suggestionLabel: (text: string) => `Use the suggestion: ${text}`,
      imageFailed: (name: string) => `Could not read the image "${name}".`,
      autoContext: 'Editor',
      autoContextOn: "The file and selection open in the computer's editor go with the message",
      autoContextOff: "Without the computer's editor context",
      mention: 'Mention File',
      mentionTitle: 'Files (@)'
    },
    login: {
      title: 'Sign In to Claude',
      intro:
        'The sign-in runs on the computer, but you finish it here: open the page, sign in and paste the code it shows.',
      method: 'How to sign in',
      methods: { claudeai: 'Claude Account', console: 'Anthropic Console', sso: 'SSO' },
      methodHints: {
        claudeai: 'Pro, Max, Team or Enterprise subscription',
        console: 'API usage billing',
        sso: 'Single sign-on of your company'
      },
      email: 'Company email',
      emailPlaceholder: 'you@company.com',
      start: 'Continue',
      starting: 'Getting the sign-in ready…',
      stepOpen: '1. Open the page and sign in with your account.',
      stepPaste: '2. Copy the code the page shows and paste it below.',
      openPage: 'Open the Sign-In Page',
      copyLink: 'Copy Link',
      codeLabel: 'Sign-in code',
      codePlaceholder: 'Paste the code here',
      submit: 'Sign In',
      submitting: 'Signing in…',
      notSignedIn: 'The computer is not signed in yet. Check the code and try again.',
      doneTitle: 'All set'
    },
    favorites: {
      edit: 'Edit favorites',
      done: 'Done editing',
      earlier: (name: string) => `Move /${name} earlier`,
      later: (name: string) => `Move /${name} later`
    },
    settings: {
      title: 'Settings',
      language: {
        label: 'Language',
        system: 'System'
      },
      theme: {
        label: 'Theme',
        system: 'System',
        dark: 'Dark',
        light: 'Light'
      },
      notifications: {
        label: 'Notifications',
        description: 'Tells you when Claude finishes, asks or fails, even with the app closed.',
        denied: 'Blocked in the browser. Allow them in the site settings and try again.',
        unsupported: 'This browser does not offer push notifications.',
        unsupportedIos: 'On iPhone or iPad, add Walph to the Home Screen to get notifications.',
        noWorker: 'Notifications only work in the published version of the app.',
        enableFailed: 'Could not turn on the notifications.',
        disableFailed: 'Could not turn off the notifications.'
      },
      device: {
        label: 'This device'
      },
      devices: {
        title: 'Paired devices',
        thisOne: 'This device',
        online: 'Online',
        lastSeen: (relative: string) => `Seen ${relative}`,
        lastSeenOn: (date: string) => `Seen on ${date}`,
        neverSeen: 'Never connected',
        pushOn: 'Notifications on',
        revoke: 'Revoke',
        revokeTitle: (name: string) => `Revoke "${name}"?`,
        revokeText: 'The device loses access right away.',
        loadFailed: 'Could not load the devices.',
        revokeFailed: 'Could not revoke the device.'
      },
      signOut: {
        label: 'Sign out of this device',
        description: 'Removes this browser from the paired devices. You will need a new code.',
        title: 'Sign out of this device?',
        text: 'You will need a new code to pair again.',
        action: 'Sign Out'
      }
    },
    toasts: {
      dismiss: 'Dismiss'
    },
    errors: {
      desktopOffline: 'The computer is offline.',
      timeout: 'The computer did not answer in time.',
      generic: 'Something went wrong. Try again.'
    }
  },
  es: {
    nav: {
      back: 'Volver',
      settings: 'Configuración',
      menu: 'Acciones de la sesión'
    },
    connection: {
      connecting: 'Conectando con el servidor…',
      offline: 'Sin conexión con el servidor. Reconectando…'
    },
    pair: {
      title: 'Vincular este navegador',
      intro: 'Escribe el código que Walph muestra en el computador o abre el enlace del código QR.',
      codeLabel: 'Código de vinculación',
      codeHint: 'En Walph en el computador: Configuración, Acceso remoto, Generar código.',
      deviceLabel: 'Nombre de este dispositivo',
      submit: 'Vincular',
      submitting: 'Vinculando…',
      errors: {
        invalidCode: 'El código debe tener 8 caracteres (letras y números).',
        rejected: 'El código no es válido, venció o ya se usó. Genera otro en el computador.',
        rateLimited: 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.',
        network: 'No se pudo comunicar con el servidor. Revisa la conexión.',
        generic: (status: number) => `No se pudo vincular (error ${status}).`
      }
    },
    home: {
      title: 'Computadores',
      emptyTitle: 'Ningún computador registrado',
      emptyText: 'Registra un computador en Acceso remoto, en la configuración de Walph, para verlo aquí.',
      online: 'En línea',
      offline: 'Sin conexión',
      lastSeen: (relative: string) => `Visto ${relative}`,
      lastSeenOn: (date: string) => `Visto el ${date}`,
      neverSeen: 'Nunca conectado',
      loading: 'Cargando espacios de trabajo…',
      loadFailed: 'No se pudieron cargar los espacios de trabajo.',
      offlineNote: 'El computador está sin conexión. Sus espacios de trabajo vuelven cuando se reconecte.',
      noWorkspaces: 'No hay ningún espacio de trabajo abierto en este computador.',
      dormant: 'En reposo',
      sessions: (n: number) => plural(n, '1 sesión', `${n} sesiones`),
      unread: (n: number) => plural(n, '1 sin leer', `${n} sin leer`),
      pending: (n: number) => plural(n, '1 solicitud pendiente', `${n} solicitudes pendientes`)
    },
    notifyBanner: {
      title: '¿Recibir notificaciones?',
      text: 'Entérate cuando Claude termine, pregunte o falle, incluso con la app cerrada.',
      enable: 'Activar',
      later: 'Ahora no'
    },
    workspace: {
      newSession: 'Nueva sesión',
      opening: 'Abriendo…',
      live: 'Sesiones abiertas',
      previous: 'Sesiones anteriores',
      noLive: 'No hay ninguna sesión abierta en este espacio de trabajo.',
      noPrevious: 'No hay sesiones anteriores.',
      loadFailed: 'No se pudieron cargar las sesiones anteriores.',
      gone: 'Este espacio de trabajo ya no está abierto en el computador.',
      backHome: 'Volver a los computadores',
      favorite: 'Marcar como favorita',
      unfavorite: 'Quitar de favoritas',
      resume: (title: string) => `Reanudar ${title}`
    },
    conversation: {
      untitled: 'Sesión',
      loading: 'Abriendo la sesión…',
      loadFailed: 'No se pudo abrir esta sesión.',
      desktopOffline: 'El computador está sin conexión. La sesión continúa cuando vuelva.',
      gone: 'Esta sesión ya no está abierta en el computador.',
      goToWorkspace: 'Ver las sesiones del espacio de trabajo',
      loadEarlier: 'Cargar mensajes anteriores',
      loadingEarlier: 'Cargando…',
      stale: 'No se pudo actualizar esta sesión. Reintentando…',
      ended: 'La sesión se cerró en el computador.',
      menu: {
        rename: 'Cambiar nombre',
        favorite: 'Marcar como favorita',
        unfavorite: 'Quitar de favoritas',
        usage: 'Uso del plan',
        close: 'Cerrar sesión',
        newSession: 'Nueva sesión'
      },
      renameTitle: 'Cambiar nombre de la sesión',
      renameLabel: 'Título de la sesión',
      renameHint: 'Déjalo vacío para volver al título automático.',
      closeTitle: '¿Cerrar esta sesión?',
      closeText: 'La sesión se cierra en el computador. Puedes reanudarla después desde "Sesiones anteriores".',
      closeAction: 'Cerrar sesión',
      clearFailed: (reason: string) => `No se pudo abrir una nueva sesión ahora.${reason ? ` ${reason}` : ''}`
    },
    prompt: {
      label: 'Mensaje para Claude',
      placeholder: 'Pregunta a Claude… (/ comandos)',
      placeholderWorking: 'Escribe para poner en cola…',
      placeholderLoading: 'La sesión está iniciando… ya puedes escribir',
      placeholderOffline: 'El computador está sin conexión',
      camera: 'Tomar una foto',
      gallery: 'Adjuntar una imagen',
      commands: 'Comandos',
      commandsTitle: 'Comandos (/)',
      suggestion: 'Usar la sugerencia',
      suggestionLabel: (text: string) => `Usar la sugerencia: ${text}`,
      imageFailed: (name: string) => `No se pudo leer la imagen "${name}".`,
      autoContext: 'Editor',
      autoContextOn: 'El archivo y la selección abiertos en el editor del ordenador van con el mensaje',
      autoContextOff: 'Sin el contexto del editor del ordenador',
      mention: 'Mencionar archivo',
      mentionTitle: 'Archivos (@)'
    },
    login: {
      title: 'Iniciar sesión en Claude',
      intro:
        'El inicio de sesión se ejecuta en el ordenador, pero lo terminas aquí: abre la página, entra y pega el código que muestra.',
      method: 'Cómo iniciar sesión',
      methods: { claudeai: 'Cuenta de Claude', console: 'Consola de Anthropic', sso: 'SSO' },
      methodHints: {
        claudeai: 'Suscripción Pro, Max, Team o Enterprise',
        console: 'Facturación por uso de la API',
        sso: 'Inicio de sesión único de tu empresa'
      },
      email: 'Correo de la empresa',
      emailPlaceholder: 'tu@empresa.com',
      start: 'Continuar',
      starting: 'Preparando el inicio de sesión…',
      stepOpen: '1. Abre la página e inicia sesión con tu cuenta.',
      stepPaste: '2. Copia el código que muestra la página y pégalo abajo.',
      openPage: 'Abrir la página de inicio de sesión',
      copyLink: 'Copiar enlace',
      codeLabel: 'Código de inicio de sesión',
      codePlaceholder: 'Pega el código aquí',
      submit: 'Iniciar sesión',
      submitting: 'Iniciando sesión…',
      notSignedIn: 'El ordenador aún no ha iniciado sesión. Revisa el código e inténtalo de nuevo.',
      doneTitle: 'Todo listo'
    },
    favorites: {
      edit: 'Editar favoritos',
      done: 'Terminar edición',
      earlier: (name: string) => `Mover /${name} antes`,
      later: (name: string) => `Mover /${name} después`
    },
    settings: {
      title: 'Configuración',
      language: {
        label: 'Idioma',
        system: 'Sistema'
      },
      theme: {
        label: 'Tema',
        system: 'Sistema',
        dark: 'Oscuro',
        light: 'Claro'
      },
      notifications: {
        label: 'Notificaciones',
        description: 'Avisa cuando Claude termina, pregunta o falla, incluso con la app cerrada.',
        denied: 'Bloqueadas en el navegador. Permítelas en la configuración del sitio e inténtalo de nuevo.',
        unsupported: 'Este navegador no ofrece notificaciones push.',
        unsupportedIos: 'En iPhone o iPad, agrega Walph a la pantalla de inicio para recibir notificaciones.',
        noWorker: 'Las notificaciones solo funcionan en la versión publicada de la app.',
        enableFailed: 'No se pudieron activar las notificaciones.',
        disableFailed: 'No se pudieron desactivar las notificaciones.'
      },
      device: {
        label: 'Este dispositivo'
      },
      devices: {
        title: 'Dispositivos vinculados',
        thisOne: 'Este dispositivo',
        online: 'En línea',
        lastSeen: (relative: string) => `Visto ${relative}`,
        lastSeenOn: (date: string) => `Visto el ${date}`,
        neverSeen: 'Nunca conectado',
        pushOn: 'Notificaciones activas',
        revoke: 'Revocar',
        revokeTitle: (name: string) => `¿Revocar "${name}"?`,
        revokeText: 'El dispositivo pierde el acceso de inmediato.',
        loadFailed: 'No se pudieron cargar los dispositivos.',
        revokeFailed: 'No se pudo revocar el dispositivo.'
      },
      signOut: {
        label: 'Cerrar sesión en este dispositivo',
        description: 'Quita este navegador de los dispositivos vinculados. Necesitarás un código nuevo.',
        title: '¿Cerrar sesión en este dispositivo?',
        text: 'Necesitarás un código nuevo para vincular de nuevo.',
        action: 'Cerrar sesión'
      }
    },
    toasts: {
      dismiss: 'Descartar aviso'
    },
    errors: {
      desktopOffline: 'El computador está sin conexión.',
      timeout: 'El computador no respondió a tiempo.',
      generic: 'Algo salió mal. Inténtalo de nuevo.'
    }
  }
})
