import { lazy, Suspense, useState } from 'react';
import { iconSize } from '../../../shared/icons/components/icons';
import { MachineSettings } from '../../../features/machine/report/components/MachineSettings';
import { blockingCount, machineReport } from '../../../features/machine/report/model/machine-report';
import { useMachineCheck } from '../../../features/machine/report/hooks/use-machine-check';
import { useToolInstalls } from '../../../features/machine/tools/hooks/use-tool-installs';
import { NewSession } from '../../../features/new-session/page/components/NewSession';
import { useUsedPlatforms } from '../../../features/projects/list/hooks/use-used-platforms';
import { ScreenBoundary } from '../../../shared/feedback/components/screen-boundary';
import { AgentApproval } from '../../../features/sessions/agent/approval/components/AgentApproval';
import { Sessions, prefetchSessions } from '../../../features/sessions/list/page/components/Sessions';
import { Skeleton } from '../../../shared/feedback/components/skeleton';
import { UpdateBanner } from '../../../features/updates/components/UpdateBanner';
import { useUpdate } from '../../../features/updates/hooks/use-update';
import { isPage, pages, type PageId } from '../../navigation/constants/pages.constants';
import { useNavigation } from '../../navigation/hooks/use-navigation';
import { invoke, useRunner } from '../../../shared/runner/model/runner';
import { SideMenu } from './SideMenu';

// Loaded on first use: the guides (with their Markdown renderer) and custom flows are not needed to start a session.
const HelpCenter = lazy(() => import('../../../features/help/center/components/HelpCenter').then(module => ({ default: module.HelpCenter })));
const Projects = lazy(() => import('../../../features/projects/list/components/Projects').then(module => ({ default: module.Projects })));
const Mirror = lazy(() => import('../../../features/mirror/stage/components/Mirror').then(module => ({ default: module.Mirror })));
const Agents = lazy(() => import('../../../features/agents/overview/components/Agents').then(module => ({ default: module.Agents })));
// Warm the chunks once the first screen is idle, so opening them later does not wait on disk.
const warm = () => { void import('../../../features/projects/list/components/Projects'); prefetchSessions(); void import('../../../features/mirror/stage/components/Mirror'); void import('../../../features/agents/overview/components/Agents'); void import('../../../features/help/center/components/HelpCenter'); };
if ('requestIdleCallback' in window) window.requestIdleCallback(warm, { timeout: 3000 }); else setTimeout(warm, 1500);
const loading = <Skeleton label="Carregando…" />;

function PageTitle({ page }: { page: PageId }) {
  const { icon: Icon, label } = pages.find(item => item.id === page)!;
  return <h1><Icon size={iconSize.lg} aria-hidden="true" />{label}</h1>;
}

export function App() {
  const { page, setPage, opened, choose, openItem, helpGuide, focus, openSession, openGuide, openRequirements, newSessionFor } = useNavigation();
  // The core fell over too often to be restarted: every screen would fail on its own, so the app says it once and offers the way back.
  const [coreStopped, setCoreStopped] = useState(false);
  useRunner('core.stopped', () => setCoreStopped(true));
  const machine = useMachineCheck(page === 'doctor');
  const installer = useToolInstalls(machine);
  const report = machineReport(machine.prerequisites);
  const usedPlatforms = useUsedPlatforms(page === 'repos');
  const { update, versionCheck, checkUpdate, prepareUpdate, applyUpdate, dismissUpdate } = useUpdate();


  return <div className="app">
    <a className="skip-link" href="#main-content">Ir para o conteúdo</a>
    <SideMenu page={page} pending={blockingCount(report, usedPlatforms)} version={versionCheck} onOpen={setPage} onCheckVersion={() => { void checkUpdate(); }} />
    <main id="main-content" tabIndex={-1}>
      {coreStopped && <div className="notice" role="alert" data-tone="warn" data-testid="core-stopped"><span>O Runner parou de responder e as sessões foram encerradas.</span><button type="button" onClick={() => { void invoke('app.relaunch', {}); }}>Reabrir o Runner</button></div>}
      <UpdateBanner status={update} onPrepare={() => { void prepareUpdate(); }} onApply={() => { void applyUpdate(); }} onDismiss={dismissUpdate} />
      <div className="page" hidden={page !== 'doctor'}>
        <MachineSettings title={<PageTitle page="doctor" />} machine={machine} report={report} usedPlatforms={usedPlatforms} installer={installer} active={page === 'doctor'} onOpenSessions={() => setPage('sessions')} />
      </div>
      <div className="page" hidden={page !== 'repos'}>
        <PageTitle page="repos" /><p className="page-description">Adicione projetos e edite o arquivo de configuração de cada um.</p>
        {opened.has('repos') && <ScreenBoundary><Suspense fallback={loading}><Projects focus={focus} installer={installer} onNewSession={newSessionFor} onOpenSettings={() => setPage('doctor')} onOpenGuide={openGuide} /></Suspense></ScreenBoundary>}
      </div>
      <div className="page" hidden={page !== 'new'}>
        <PageTitle page="new" /><p className="page-description">Escolha o projeto e onde rodar.</p>
        <ScreenBoundary><NewSession installer={installer} active={page === 'new'} choose={choose} onStarted={() => setPage('sessions')} onOpen={openSession} onPrerequisites={() => setPage('doctor')} onOpenGuide={openGuide} onRequirements={openRequirements} /></ScreenBoundary>
      </div>
      <div className="page" hidden={page !== 'sessions'}>
        <PageTitle page="sessions" /><p className="page-description">Acompanhe execuções, abra resultados e consulte os logs de cada sessão.</p>
        {opened.has('sessions') && <ScreenBoundary><Sessions active={page === 'sessions'} open={openItem} onNewSession={() => setPage('new')} onConfigureRepositories={() => setPage('repos')} /></ScreenBoundary>}
      </div>
      <div className="page" hidden={page !== 'mirror'}>
        {opened.has('mirror') && <ScreenBoundary><Suspense fallback={loading}><Mirror title={<PageTitle page="mirror" />} active={page === 'mirror'} onOpenGuide={openGuide} /></Suspense></ScreenBoundary>}
      </div>
      <div className="page" hidden={page !== 'agents'}>
        <PageTitle page="agents" /><p className="page-description">Ligue o Claude Code ao Mobile Runner para ele rodar, ver e mexer nos seus apps por você. Deixe o Runner aberto enquanto o agente trabalha.</p>
        {page === 'agents' && <ScreenBoundary><Suspense fallback={loading}><Agents /></Suspense></ScreenBoundary>}
      </div>
      <div className="page" hidden={page !== 'help'}>
        <PageTitle page="help" /><p className="page-description">Guias para configurar projetos, rodar aplicativos e acompanhar seus aparelhos.</p>
        {opened.has('help') && <ScreenBoundary><Suspense fallback={loading}><HelpCenter onNavigate={id => { if (isPage(id)) setPage(id); }} open={helpGuide && { file: helpGuide.id, request: helpGuide.request }} /></Suspense></ScreenBoundary>}
      </div>
    </main>
    <AgentApproval />
  </div>;
}
