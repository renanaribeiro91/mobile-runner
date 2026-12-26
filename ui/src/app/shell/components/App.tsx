import { AgentApproval } from '../../../features/sessions/agent/approval/components/AgentApproval';
import { MachineSettings } from '../../../features/machine/report/components/MachineSettings';
import { useMachineCheck } from '../../../features/machine/report/hooks/use-machine-check';
import { blockingCount, machineReport } from '../../../features/machine/report/model/machine-report';
import { useToolInstalls } from '../../../features/machine/tools/hooks/use-tool-installs';
import { NewSession } from '../../../features/new-session/page/components/NewSession';
import { useUsedPlatforms } from '../../../features/projects/list/hooks/use-used-platforms';
import { Sessions } from '../../../features/sessions/list/page/components/Sessions';
import { UpdateBanner } from '../../../features/updates/components/UpdateBanner';
import { useUpdate } from '../../../features/updates/hooks/use-update';
import { ScreenBoundary } from '../../../shared/feedback/components/ScreenBoundary';
import { isPage } from '../../navigation/constants/pages.constants';
import { useNavigation } from '../../navigation/hooks/use-navigation';
import { Agents, HelpCenter, Mirror, Projects } from '../model/lazy-screens';
import { CoreStopped } from './CoreStopped';
import { LazyScreen } from './LazyScreen';
import { Page } from './Page';
import { PageTitle } from './PageTitle';
import { SideMenu } from './SideMenu';

export function App() {
  const { page, setPage, opened, choose, openItem, helpGuide, focus, openSession, openGuide, openRequirements, newSessionFor } = useNavigation();
  const machine = useMachineCheck(page === 'doctor');
  const installer = useToolInstalls(machine);
  const report = machineReport(machine.prerequisites);
  const usedPlatforms = useUsedPlatforms(page === 'repos');
  const { update, versionCheck, checkUpdate, prepareUpdate, applyUpdate, dismissUpdate } = useUpdate();

  return <div className="app">
    <a className="skip-link" href="#main-content">Ir para o conteúdo</a>
    <SideMenu page={page} pending={blockingCount(report, usedPlatforms)} version={versionCheck} onOpen={setPage} onCheckVersion={() => { void checkUpdate(); }} />
    <main id="main-content" tabIndex={-1}>
      <CoreStopped />
      <UpdateBanner status={update} onPrepare={() => { void prepareUpdate(); }} onApply={() => { void applyUpdate(); }} onDismiss={dismissUpdate} />
      <Page id="doctor" current={page}>
        <MachineSettings title={<PageTitle page="doctor" />} machine={machine} report={report} usedPlatforms={usedPlatforms} installer={installer} active={page === 'doctor'} onOpenSessions={() => setPage('sessions')} />
      </Page>
      <Page id="repos" current={page} description="Adicione projetos e edite o arquivo de configuração de cada um.">
        <LazyScreen when={opened.has('repos')}><Projects focus={focus} installer={installer} onNewSession={newSessionFor} onOpenSettings={() => setPage('doctor')} onOpenGuide={openGuide} /></LazyScreen>
      </Page>
      <Page id="new" current={page} description="Escolha o projeto e onde rodar.">
        <ScreenBoundary><NewSession installer={installer} active={page === 'new'} choose={choose} onStarted={() => setPage('sessions')} onOpen={openSession} onPrerequisites={() => setPage('doctor')} onOpenGuide={openGuide} onRequirements={openRequirements} /></ScreenBoundary>
      </Page>
      <Page id="sessions" current={page} description="Acompanhe execuções, abra resultados e consulte os logs de cada sessão.">
        <LazyScreen when={opened.has('sessions')}><Sessions active={page === 'sessions'} open={openItem} onNewSession={() => setPage('new')} onConfigureRepositories={() => setPage('repos')} /></LazyScreen>
      </Page>
      <Page id="mirror" current={page}>
        <LazyScreen when={opened.has('mirror')}><Mirror title={<PageTitle page="mirror" />} active={page === 'mirror'} onOpenGuide={openGuide} /></LazyScreen>
      </Page>
      <Page id="agents" current={page} description="Ligue o Claude Code ao Mobile Runner para ele rodar, ver e mexer nos seus apps por você. Deixe o Runner aberto enquanto o agente trabalha.">
        <LazyScreen when={page === 'agents'}><Agents /></LazyScreen>
      </Page>
      <Page id="help" current={page} description="Guias para configurar projetos, rodar aplicativos e acompanhar seus aparelhos.">
        <LazyScreen when={opened.has('help')}><HelpCenter onNavigate={id => { if (isPage(id)) setPage(id); }} open={helpGuide && { file: helpGuide.id, request: helpGuide.request }} /></LazyScreen>
      </Page>
    </main>
    <AgentApproval />
  </div>;
}
