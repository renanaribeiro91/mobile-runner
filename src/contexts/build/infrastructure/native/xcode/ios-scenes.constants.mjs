// @ts-check
/** The first Xcode whose apps iOS 27 closes at launch when they do not adopt scenes (`UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`, seen in a crash report on 2026-12-29). */
export const SCENES_XCODE = 27;

/** An app that already has scenes of its own. */
export const OWN_SCENES = /\b(?:UIWindowSceneDelegate|configurationForConnecting)\b/;

/** An AppDelegate that builds the window itself, or needs it before the scene gives it one; only reading it is fine, since the scene hands it over. */
export const OWN_WINDOW = /\bUIWindow\s*\(|\bwindow\s*=[^=]|\bwindow!|\bwindow\??\s*\.\s*rootViewController\s*=[^=]/;

/**
 * The scene delegate Apple asks for, with the storyboard the app already has. What iOS stops telling the AppDelegate once there are scenes
 * (links that open the app, going to the background and back) is handed to it, and it keeps the window that Cordova plugins ask it for.
 */
export const SCENE_DELEGATE = `
class RunnerSceneDelegate: UIResponder, UIWindowSceneDelegate {
    private var app: AppDelegate? { UIApplication.shared.delegate as? AppDelegate }
    var window: UIWindow? { didSet { app?.window = window } }

    private func open(_ contexts: Set<UIOpenURLContext>) {
        for context in contexts {
            var options: [UIApplication.OpenURLOptionsKey: Any] = [.openInPlace: context.options.openInPlace]
            if let source = context.options.sourceApplication { options[.sourceApplication] = source }
            _ = (app as UIApplicationDelegate?)?.application?(UIApplication.shared, open: context.url, options: options)
        }
    }
    private func resume(_ activity: NSUserActivity) {
        _ = (app as UIApplicationDelegate?)?.application?(UIApplication.shared, continue: activity, restorationHandler: { _ in })
    }

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        open(connectionOptions.urlContexts)
        connectionOptions.userActivities.forEach(resume)
    }
    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) { open(contexts) }
    func scene(_ scene: UIScene, continue activity: NSUserActivity) { resume(activity) }
    func sceneDidBecomeActive(_ scene: UIScene) { (app as UIApplicationDelegate?)?.applicationDidBecomeActive?(UIApplication.shared) }
    func sceneWillResignActive(_ scene: UIScene) { (app as UIApplicationDelegate?)?.applicationWillResignActive?(UIApplication.shared) }
    func sceneWillEnterForeground(_ scene: UIScene) { (app as UIApplicationDelegate?)?.applicationWillEnterForeground?(UIApplication.shared) }
    func sceneDidEnterBackground(_ scene: UIScene) { (app as UIApplicationDelegate?)?.applicationDidEnterBackground?(UIApplication.shared) }
}
`;

/** @param {string} storyboard the app's own main storyboard */
export const sceneManifest = storyboard => `	<key>UIApplicationSceneManifest</key>
	<dict>
		<key>UIApplicationSupportsMultipleScenes</key>
		<false/>
		<key>UISceneConfigurations</key>
		<dict>
			<key>UIWindowSceneSessionRoleApplication</key>
			<array>
				<dict>
					<key>UISceneConfigurationName</key>
					<string>Default Configuration</string>
					<key>UISceneDelegateClassName</key>
					<string>$(PRODUCT_MODULE_NAME).RunnerSceneDelegate</string>
					<key>UISceneStoryboardFile</key>
					<string>${storyboard}</string>
				</dict>
			</array>
		</dict>
	</dict>
`;
