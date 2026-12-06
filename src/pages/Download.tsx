import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
    Apple,
    BadgeCheck,
    ChevronDown,
    Church,
    Compass,
    Copy,
    CheckCheck,
    Download as DownloadIcon,
    ExternalLink,
    GraduationCap,
    HelpCircle,
    Landmark,
    MapPin,
    MessageCircle,
    Monitor,
    Plus,
    Search,
    Share,
    Smartphone,
    Sparkles,
    Store,
    Users,
    Wrench,
    type LucideIcon,
} from "lucide-react";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { cn } from "../lib/utils";
import { appLogo } from "../config/branding";
import heroBg from "../assets/hero-bg.jpg";

type BeforeInstallPromptEvent = Event & {
    prompt: () => Promise<void> | void;
    userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

type NavigatorStandalone = Navigator & { standalone?: boolean };

type Platform = "android" | "ios" | "ipados" | "macos" | "windows" | "linux" | "other";
type Browser = "safari" | "chrome" | "edge" | "firefox" | "samsung" | "other";
type PanelKey = "android" | "ios" | "desktop";

type Environment = {
    platform: Platform;
    browser: Browser;
    isAndroid: boolean;
    isIosDevice: boolean;
    isDesktop: boolean;
    browserLabel: string;
};

type InstallNotice = {
    tone: "info" | "success" | "warning";
    text: string;
};

const BROWSER_LABELS: Record<Browser, string> = {
    safari: "Safari",
    chrome: "Chrome",
    edge: "Edge",
    firefox: "Firefox",
    samsung: "Samsung Internet",
    other: "seu navegador",
};

function detectEnvironment(): Environment {
    const nav = typeof navigator !== "undefined" ? navigator : undefined;
    const u = (nav?.userAgent ?? "").toLowerCase();

    const isIphone = /iphone|ipod/.test(u);
    const isIpadOs = /ipad/.test(u) || (/macintosh/.test(u) && (nav?.maxTouchPoints ?? 0) > 1);
    const isIosDevice = isIphone || isIpadOs;
    const isAndroid = /android/.test(u);

    let platform: Platform = "other";
    if (isAndroid) platform = "android";
    else if (isIphone) platform = "ios";
    else if (isIpadOs) platform = "ipados";
    else if (/windows/.test(u)) platform = "windows";
    else if (/macintosh|mac os x/.test(u)) platform = "macos";
    else if (/linux/.test(u)) platform = "linux";

    let browser: Browser = "other";
    if (/edgios|edg\//.test(u)) browser = "edge";
    else if (/samsungbrowser/.test(u)) browser = "samsung";
    else if (/crios|chrome|crmo/.test(u)) browser = "chrome";
    else if (/fxios|firefox/.test(u)) browser = "firefox";
    else if (/opios|opr\//.test(u)) browser = "other";
    else if (/safari/.test(u)) browser = "safari";

    return {
        platform,
        browser,
        isAndroid,
        isIosDevice,
        isDesktop: !isAndroid && !isIosDevice,
        browserLabel: BROWSER_LABELS[browser],
    };
}

type PromptOutcome = "accepted" | "dismissed" | "unavailable" | "ignored";

type InstallPromptStore = {
    event: BeforeInstallPromptEvent | null;
    listeners: Set<() => void>;
    set: (event: BeforeInstallPromptEvent | null) => void;
    subscribe: (listener: () => void) => () => void;
};

// Captura global em escopo de módulo: o listener é registrado uma única vez, já no
// carregamento inicial do app, para não perder o evento caso ele ocorra antes de /download montar.
const installPromptStore: InstallPromptStore = {
    event: null,
    listeners: new Set(),
    set(event) {
        installPromptStore.event = event;
        installPromptStore.listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
        installPromptStore.listeners.add(listener);
        return () => {
            installPromptStore.listeners.delete(listener);
        };
    },
};

let globalInstallListenersAttached = false;

function ensureGlobalInstallListeners() {
    if (globalInstallListenersAttached || typeof window === "undefined") return;
    globalInstallListenersAttached = true;

    window.addEventListener("beforeinstallprompt", (e) => {
        const ev = e as BeforeInstallPromptEvent;
        ev.preventDefault();
        installPromptStore.set(ev);
    });

    window.addEventListener("appinstalled", () => {
        installPromptStore.set(null);
    });
}

ensureGlobalInstallListeners();

function useInstallEnvironment() {
    const env = useMemo(detectEnvironment, []);
    const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(installPromptStore.event);
    const [isStandalone, setIsStandalone] = useState(false);
    const promptingRef = useRef(false);

    useEffect(() => {
        const updateStandalone = () => {
            const standalone =
                window.matchMedia?.("(display-mode: standalone)")?.matches ||
                (window.navigator as NavigatorStandalone)?.standalone === true;
            setIsStandalone(Boolean(standalone));
        };

        const syncFromStore = () => {
            setDeferredPrompt(installPromptStore.event);
            updateStandalone();
        };

        // Sincroniza um evento capturado antes da montagem (ex.: durante a navegação SPA).
        syncFromStore();

        const unsubscribe = installPromptStore.subscribe(syncFromStore);
        window.matchMedia?.("(display-mode: standalone)")?.addEventListener?.("change", updateStandalone);

        return () => {
            unsubscribe();
            window.matchMedia?.("(display-mode: standalone)")?.removeEventListener?.("change", updateStandalone);
        };
    }, []);

    const canPrompt = Boolean(deferredPrompt);

    const promptInstall = async (): Promise<{ outcome: PromptOutcome }> => {
        // Proteção contra duplo acionamento por cliques rápidos.
        if (promptingRef.current) return { outcome: "ignored" };

        const prompt = installPromptStore.event;
        if (!prompt) return { outcome: "unavailable" };

        promptingRef.current = true;
        try {
            await prompt.prompt();
            const choice = await prompt.userChoice;
            installPromptStore.set(null);
            return { outcome: choice.outcome as "accepted" | "dismissed" };
        } catch {
            installPromptStore.set(null);
            return { outcome: "dismissed" };
        } finally {
            promptingRef.current = false;
        }
    };

    return { canPrompt, isStandalone, env, promptInstall };
}

function PhoneMockup() {
    const tiles: LucideIcon[] = [Store, Wrench, GraduationCap, Landmark, Users, Church];
    return (
        <div className="relative mx-auto w-full max-w-[260px]">
            <div className="rounded-[2.25rem] border border-border-default bg-action-strong p-2 shadow-card-hover">
                <div className="overflow-hidden rounded-[1.75rem] bg-surface-page">
                    <div className="flex items-center gap-space-2 border-b border-border-subtle bg-surface-section px-space-3 py-space-2">
                        <img src={appLogo} alt="" aria-hidden="true" className="h-5 w-auto" />
                        <span className="ml-auto h-2.5 w-10 rounded-radius-full bg-surface-subtle" />
                    </div>
                    <div className="space-y-space-3 p-space-3">
                        <div className="flex items-center gap-space-2 rounded-radius-lg border border-border-subtle bg-surface-card px-space-3 py-space-2">
                            <Search className="h-4 w-4 text-text-muted" />
                            <span className="text-text-xs text-text-muted">Buscar no seu bairro…</span>
                        </div>
                        <div className="grid grid-cols-3 gap-space-2">
                            {tiles.map((Icon, index) => (
                                <div
                                    key={index}
                                    className="flex flex-col items-center gap-space-1 rounded-radius-lg border border-border-subtle bg-surface-card p-space-2"
                                >
                                    <span className="flex h-7 w-7 items-center justify-center rounded-radius-md bg-action-primary/10">
                                        <Icon className="h-4 w-4 text-action-primary" />
                                    </span>
                                    <span className="h-1.5 w-8 rounded-radius-full bg-surface-subtle" />
                                </div>
                            ))}
                        </div>
                        <div className="rounded-radius-lg bg-action-primary/10 p-space-3">
                            <span className="block h-2 w-2/3 rounded-radius-full bg-action-primary/40" />
                            <span className="mt-space-2 block h-2 w-1/2 rounded-radius-full bg-action-primary/30" />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

function StepItem({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
    return (
        <li className="flex items-start gap-space-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-radius-lg bg-action-primary/10 text-action-primary">
                <Icon className="h-4 w-4" />
            </span>
            <span>
                <span className="block font-semibold text-text-primary">{title}</span>
                <span className="block text-text-sm text-text-secondary">{text}</span>
            </span>
        </li>
    );
}

export function Download() {
    const { canPrompt, isStandalone, env, promptInstall } = useInstallEnvironment();
    const installSectionRef = useRef<HTMLDivElement>(null);
    const copiedTimeout = useRef<number | null>(null);
    const [notice, setNotice] = useState<InstallNotice | null>(null);
    const [copied, setCopied] = useState(false);
    const [openFaq, setOpenFaq] = useState<number | null>(0);

    useEffect(() => {
        return () => {
            if (copiedTimeout.current) window.clearTimeout(copiedTimeout.current);
        };
    }, []);

    const highlighted: PanelKey | null = isStandalone
        ? null
        : env.isAndroid
            ? "android"
            : env.isIosDevice
                ? "ios"
                : "desktop";

    const scrollToInstall = () => {
        const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
        installSectionRef.current?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    };

    const runInstallPrompt = async () => {
        const res = await promptInstall();
        if (res.outcome === "ignored") return;
        if (res.outcome === "accepted") {
            setNotice({ tone: "success", text: "Instalação iniciada. Se aparecer um aviso, confirme para concluir." });
        } else if (res.outcome === "dismissed") {
            setNotice({ tone: "info", text: "Tudo bem! Você pode instalar quando quiser — basta tocar no botão novamente." });
        } else {
            setNotice({ tone: "warning", text: "A instalação automática não está disponível neste navegador. Siga as instruções abaixo." });
        }
    };

    const handlePrimaryAction = () => {
        setNotice(null);
        if (canPrompt) {
            void runInstallPrompt();
            return;
        }
        scrollToInstall();
        if (env.isIosDevice) {
            setNotice({ tone: "info", text: "No iPhone e no iPad a instalação é feita pelo Safari. Veja o passo a passo abaixo." });
        } else {
            setNotice({ tone: "warning", text: "Não foi possível abrir a instalação automática. Siga as instruções do seu dispositivo." });
        }
    };

    const handleCopyLink = async () => {
        const url = typeof window !== "undefined" ? window.location.href : "https://temakinobairro.com.br/download";
        let success = false;

        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(url);
                success = true;
            }
        } catch {
            success = false;
        }

        if (!success) {
            try {
                const textarea = document.createElement("textarea");
                textarea.value = url;
                textarea.setAttribute("readonly", "");
                textarea.style.position = "fixed";
                textarea.style.opacity = "0";
                document.body.appendChild(textarea);
                textarea.select();
                success = document.execCommand("copy");
                document.body.removeChild(textarea);
            } catch {
                success = false;
            }
        }

        if (success) {
            setCopied(true);
            if (copiedTimeout.current) window.clearTimeout(copiedTimeout.current);
            copiedTimeout.current = window.setTimeout(() => setCopied(false), 2200);
        } else {
            setNotice({ tone: "warning", text: "Não foi possível copiar o endereço automaticamente. Você pode copiá-lo da barra do navegador." });
        }
    };

    const primaryLabel = canPrompt ? "Instalar aplicativo" : env.isIosDevice ? "Ver como instalar" : "Instalar agora";

    const panelClass = (isActive: boolean) =>
        cn(
            "border-border-subtle p-space-6 flex flex-col gap-space-4 transition-shadow",
            isActive && "order-first lg:order-none border-action-primary/50 ring-2 ring-action-primary/40 shadow-card-hover"
        );

    const detectedBadge = (
        <span className="inline-flex w-fit items-center gap-space-1 rounded-radius-full bg-action-primary/10 px-space-3 py-1 text-text-xs font-semibold text-action-primary">
            <BadgeCheck className="h-3.5 w-3.5" />
            Detectado no seu dispositivo
        </span>
    );

    const toneClass: Record<InstallNotice["tone"], string> = {
        info: "border-border-subtle bg-surface-subtle/70",
        success: "border-status-success/30 bg-status-success/10",
        warning: "border-status-warning/30 bg-status-warning/10",
    };

    const toneIconClass: Record<InstallNotice["tone"], string> = {
        info: "text-action-primary",
        success: "text-status-success",
        warning: "text-status-warning",
    };

    const benefits: Array<{ icon: LucideIcon; title: string; text: string }> = [
        { icon: MapPin, title: "Encontre perto de você", text: "Descubra comércios e serviços do seu bairro." },
        { icon: Compass, title: "Tudo em um só lugar", text: "Empresas, profissionais e instituições reunidos." },
        { icon: Smartphone, title: "Acesso rápido", text: "Tenha o aplicativo disponível na tela inicial." },
        { icon: Users, title: "Valorize o comércio local", text: "Conheça e prestigie os negócios da sua região." },
    ];

    const faqs = [
        {
            q: "O aplicativo é gratuito?",
            a: "Sim. O acesso ao Tem Aki no Bairro é gratuito, conforme as condições atuais do serviço.",
        },
        {
            q: "Preciso baixar pela Play Store?",
            a: "Não é obrigatório. No Android você pode instalar direto pelo navegador (PWA) ou usar a experiência TWA já publicada. Em ambos os casos o aplicativo abre normalmente.",
        },
        {
            q: "Posso instalar no iPhone?",
            a: "Sim. No iPhone e no iPad a instalação é feita pelo Safari, em Compartilhar › Adicionar à Tela de Início.",
        },
        {
            q: "O aplicativo funciona sem internet?",
            a: "Algumas informações exigem conexão com a internet. Após o primeiro acesso, partes podem carregar mais rápido, mas a busca atualizada depende da conexão.",
        },
        {
            q: "Como faço para abrir o aplicativo depois de instalar?",
            a: "Depois de instalar, abra pelo ícone “Tem Aki” na tela inicial do seu dispositivo. Você também pode acessar pelo endereço temakinobairro.com.br/app.",
        },
    ];

    return (
        <div
            className="space-y-space-12 overflow-x-hidden"
            style={{
                paddingLeft: "env(safe-area-inset-left, 0px)",
                paddingRight: "env(safe-area-inset-right, 0px)",
            }}
        >
            <style>{`
                @keyframes tk-rise { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
                .tk-rise { animation: tk-rise .5s ease-out both; }
                @media (prefers-reduced-motion: reduce) { .tk-rise { animation: none; } }
            `}</style>

            {/* SEÇÃO A — Apresentação principal */}
            <section className="relative overflow-hidden rounded-radius-2xl border border-border-subtle bg-surface-card shadow-card">
                <div
                    className="absolute inset-0 opacity-25"
                    style={{
                        backgroundImage: `url(${heroBg})`,
                        backgroundSize: "cover",
                        backgroundPosition: "center",
                    }}
                />
                <div className="absolute inset-0 bg-gradient-to-br from-action-primary/20 via-surface-page/60 to-surface-page/90" />
                <div className="relative p-space-6 md:p-space-12">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-space-8 items-center">
                        <div className="tk-rise space-y-space-6">
                            <img src={appLogo} alt="Tem Aki no Bairro" className="h-14 w-auto max-w-[230px] object-contain" />
                            <div>
                                <span className="inline-flex items-center gap-space-2 rounded-radius-full border border-action-primary/20 bg-action-primary/10 px-space-3 py-1 text-text-xs font-semibold text-action-primary">
                                    <Sparkles className="h-3.5 w-3.5" />
                                    Instalação em poucos segundos
                                </span>
                                <h1 className="mt-space-4 text-text-4xl md:text-text-5xl font-bold text-text-primary leading-tight">
                                    Tem Aki no Bairro na palma da sua mão!
                                </h1>
                                <p className="mt-space-3 text-text-lg text-text-secondary">
                                    Instale nosso aplicativo e encontre comércios, serviços e profissionais do seu bairro de maneira
                                    rápida e fácil.
                                </p>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-space-3">
                                {isStandalone ? (
                                    <Link to="/app" className="sm:w-auto">
                                        <Button size="lg" className="w-full shadow-button-primary">
                                            <ExternalLink className="h-5 w-5 mr-2" />
                                            Abrir aplicativo
                                        </Button>
                                    </Link>
                                ) : (
                                    <>
                                        <Button
                                            size="lg"
                                            className="w-full sm:w-auto shadow-button-primary"
                                            onClick={handlePrimaryAction}
                                        >
                                            <DownloadIcon className="h-5 w-5 mr-2" />
                                            {primaryLabel}
                                        </Button>
                                        <Link to="/app" className="sm:w-auto">
                                            <Button variant="secondary" size="lg" className="w-full">
                                                <ExternalLink className="h-5 w-5 mr-2" />
                                                Abrir aplicativo
                                            </Button>
                                        </Link>
                                    </>
                                )}
                            </div>
                        </div>

                        <div className="hidden lg:flex justify-center">
                            <PhoneMockup />
                        </div>
                    </div>
                </div>
            </section>

            {/* SEÇÃO B — Instalação inteligente */}
            <section ref={installSectionRef} className="space-y-space-6 scroll-mt-24">
                <div className="flex items-center gap-space-3">
                    <Smartphone className="h-6 w-6 text-action-primary" />
                    <h2 className="text-text-2xl font-bold text-text-primary">Instalação inteligente</h2>
                </div>
                <p className="text-text-sm text-text-secondary">
                    Identificamos o seu dispositivo e destacamos o passo a passo mais adequado. Você também pode consultar as
                    instruções de qualquer outra plataforma.
                </p>

                {notice && (
                    <Card className={cn("p-space-4", toneClass[notice.tone])}>
                        <div className="flex items-start gap-space-3">
                            <BadgeCheck className={cn("h-5 w-5 mt-0.5 shrink-0", toneIconClass[notice.tone])} />
                            <div className="text-text-sm text-text-secondary">{notice.text}</div>
                        </div>
                    </Card>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-space-6">
                    {/* ANDROID */}
                    <Card className={panelClass(highlighted === "android")}>
                        <div className="flex items-center gap-space-3">
                            <span className="flex h-11 w-11 items-center justify-center rounded-radius-lg bg-action-primary/10">
                                <Smartphone className="h-5 w-5 text-action-primary" />
                            </span>
                            <span className="text-text-lg font-bold text-text-primary">Instale no Android</span>
                        </div>
                        {highlighted === "android" && detectedBadge}
                        <p className="text-text-sm text-text-secondary">Tenha o Tem Aki no Bairro sempre à mão!</p>
                        <div className="mt-auto">
                            {isStandalone ? (
                                <Link to="/app" className="block">
                                    <Button size="lg" className="w-full">
                                        <ExternalLink className="h-5 w-5 mr-2" />
                                        Abrir aplicativo
                                    </Button>
                                </Link>
                            ) : canPrompt ? (
                                <Button size="lg" className="w-full" onClick={() => void runInstallPrompt()}>
                                    <DownloadIcon className="h-5 w-5 mr-2" />
                                    Instalar aplicativo
                                </Button>
                            ) : (
                                <ol className="space-y-space-2 text-text-sm text-text-secondary list-decimal list-inside">
                                    <li>Toque no menu do navegador (três pontinhos).</li>
                                    <li>Escolha “Instalar app” ou “Adicionar à tela inicial”.</li>
                                    <li>Confirme a instalação.</li>
                                </ol>
                            )}
                        </div>
                    </Card>

                    {/* IPHONE E IPAD */}
                    <Card className={panelClass(highlighted === "ios")}>
                        <div className="flex items-center gap-space-3">
                            <span className="flex h-11 w-11 items-center justify-center rounded-radius-lg bg-action-primary/10">
                                <Apple className="h-5 w-5 text-action-primary" />
                            </span>
                            <span className="text-text-lg font-bold text-text-primary">Instale no iPhone ou iPad</span>
                        </div>
                        {highlighted === "ios" && detectedBadge}
                        <p className="text-text-sm text-text-secondary">
                            Adicione o Tem Aki no Bairro à tela inicial e tenha acesso rápido sempre que precisar.
                        </p>
                        {env.isIosDevice && env.browser !== "safari" && (
                            <div className="rounded-radius-lg border border-status-warning/30 bg-status-warning/10 p-space-3 text-text-sm text-text-secondary">
                                Você está usando {env.browserLabel}. Para instalar, abra este endereço no Safari.
                            </div>
                        )}
                        <ol className="space-y-space-3">
                            <StepItem
                                icon={Compass}
                                title="Abra esta página no Safari"
                                text="A instalação no iPhone e no iPad é feita pelo Safari."
                            />
                            <StepItem
                                icon={Share}
                                title="Toque no botão Compartilhar"
                                text="O ícone de compartilhar fica na barra do Safari."
                            />
                            <StepItem
                                icon={Plus}
                                title="Adicionar à Tela de Início"
                                text="Escolha essa opção e confirme em “Adicionar”."
                            />
                        </ol>
                        <div className="mt-auto">
                            <Button variant="secondary" size="lg" className="w-full" onClick={() => void handleCopyLink()}>
                                {copied ? (
                                    <CheckCheck className="h-5 w-5 mr-2 text-status-success" />
                                ) : (
                                    <Copy className="h-5 w-5 mr-2" />
                                )}
                                {copied ? "Endereço copiado!" : "Copiar endereço da página"}
                            </Button>
                        </div>
                    </Card>

                    {/* COMPUTADOR */}
                    <Card className={panelClass(highlighted === "desktop")}>
                        <div className="flex items-center gap-space-3">
                            <span className="flex h-11 w-11 items-center justify-center rounded-radius-lg bg-action-primary/10">
                                <Monitor className="h-5 w-5 text-action-primary" />
                            </span>
                            <span className="text-text-lg font-bold text-text-primary">Use também no computador</span>
                        </div>
                        {highlighted === "desktop" && detectedBadge}
                        <p className="text-text-sm text-text-secondary">
                            Quando o navegador oferecer suporte, você pode instalar o aplicativo pelo ícone de instalação da barra
                            de endereço ou pelo menu do navegador.
                        </p>
                        <div className="mt-auto">
                            {canPrompt ? (
                                <Button size="lg" className="w-full" onClick={() => void runInstallPrompt()}>
                                    <DownloadIcon className="h-5 w-5 mr-2" />
                                    Instalar aplicativo
                                </Button>
                            ) : (
                                <ol className="space-y-space-2 text-text-sm text-text-secondary list-decimal list-inside">
                                    <li>Abra o site no Chrome ou Edge.</li>
                                    <li>Clique no ícone de instalação na barra de endereço, se aparecer.</li>
                                    <li>Ou use o site no navegador normalmente.</li>
                                </ol>
                            )}
                        </div>
                    </Card>
                </div>
            </section>

            {/* SEÇÃO C — Já instalou? */}
            <section className="rounded-radius-2xl border border-border-subtle bg-surface-card shadow-card p-space-6 md:p-space-10">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-space-6">
                    <div>
                        <h2 className="text-text-2xl md:text-text-3xl font-bold text-text-primary">Já instalou? Então vamos começar!</h2>
                        <p className="mt-space-2 text-text-sm text-text-secondary">
                            Abra o Tem Aki no Bairro e encontre o que você precisa no seu bairro agora mesmo.
                        </p>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-space-3">
                        <Link to="/app" className="sm:w-auto">
                            <Button size="lg" className="w-full shadow-button-primary">
                                <ExternalLink className="h-5 w-5 mr-2" />
                                Abrir Tem Aki no Bairro
                            </Button>
                        </Link>
                        <a
                            href="https://wa.me/5511999999999?text=Olá,%20quero%20cadastrar%20meu%20negócio%20no%20Tem%20Aki%20no%20Bairro"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="sm:w-auto"
                        >
                            <Button variant="ghost" size="lg" className="w-full border border-border-subtle">
                                <MessageCircle className="h-5 w-5 mr-2" />
                                Cadastrar meu negócio
                            </Button>
                        </a>
                    </div>
                </div>
            </section>

            {/* SEÇÃO D — Benefícios */}
            <section className="space-y-space-6">
                <div className="flex items-center gap-space-3">
                    <Store className="h-6 w-6 text-action-primary" />
                    <h2 className="text-text-2xl font-bold text-text-primary">Por que usar o aplicativo</h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-space-4">
                    {benefits.map((benefit) => {
                        const Icon = benefit.icon;
                        return (
                            <Card key={benefit.title} className="border-border-subtle p-space-5">
                                <span className="flex h-11 w-11 items-center justify-center rounded-radius-lg bg-action-primary/10">
                                    <Icon className="h-5 w-5 text-action-primary" />
                                </span>
                                <div className="mt-space-3 font-bold text-text-primary">{benefit.title}</div>
                                <div className="mt-space-1 text-text-sm text-text-secondary">{benefit.text}</div>
                            </Card>
                        );
                    })}
                </div>
            </section>

            {/* SEÇÃO E — Dúvidas frequentes */}
            <section className="space-y-space-6">
                <div className="flex items-center gap-space-3">
                    <HelpCircle className="h-6 w-6 text-action-primary" />
                    <h2 className="text-text-2xl font-bold text-text-primary">Dúvidas frequentes</h2>
                </div>
                <div className="space-y-space-3">
                    {faqs.map((faq, index) => {
                        const isOpen = openFaq === index;
                        return (
                            <div
                                key={faq.q}
                                className="overflow-hidden rounded-radius-xl border border-border-subtle bg-surface-card"
                            >
                                <button
                                    type="button"
                                    aria-expanded={isOpen}
                                    onClick={() => setOpenFaq(isOpen ? null : index)}
                                    className="flex w-full items-center justify-between gap-space-4 p-space-4 text-left"
                                >
                                    <span className="text-text-sm font-semibold text-text-primary">{faq.q}</span>
                                    <ChevronDown
                                        className={cn(
                                            "h-5 w-5 shrink-0 text-action-primary transition-transform",
                                            isOpen && "rotate-180"
                                        )}
                                    />
                                </button>
                                {isOpen && <div className="px-space-4 pb-space-4 text-text-sm text-text-secondary">{faq.a}</div>}
                            </div>
                        );
                    })}
                </div>
            </section>

            {/* SEÇÃO F — Documentos legais */}
            <section className="rounded-radius-2xl border border-border-subtle bg-surface-subtle p-space-6 md:p-space-8">
                <h2 className="text-text-xl font-bold text-text-primary">Documentos e condições</h2>
                <p className="mt-space-2 text-text-sm text-text-secondary">
                    Consulte os documentos que regem o uso da plataforma e o cadastro de estabelecimentos.
                </p>
                <div className="mt-space-4 flex flex-wrap gap-x-space-6 gap-y-space-2">
                    <Link to="/terms-of-use" className="text-text-sm font-semibold text-action-primary underline-offset-2 hover:underline">
                        Termos de Serviço
                    </Link>
                    <Link to="/politica-de-privacidade" className="text-text-sm font-semibold text-action-primary underline-offset-2 hover:underline">
                        Política de Privacidade
                    </Link>
                </div>
            </section>
        </div>
    );
}
