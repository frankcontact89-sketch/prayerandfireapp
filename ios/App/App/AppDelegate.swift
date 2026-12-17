import UIKit
import AVFoundation
#if !PF_NO_CALLKIT
import CallKit
#endif
import ContactsUI
import Capacitor
import Security
import CryptoKit
import OSLog

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        window?.backgroundColor = .black
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
    }

    func applicationWillTerminate(_ application: UIApplication) {
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }
}

class PrayerBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PrayerAudioRoutePlugin())
        bridge?.registerPluginInstance(AdminDeviceProofPlugin())
    }
}

// A local Keychain credential is not an administrator role or a PIN grant.
// Only the server issues a short-lived challenge and verifies the signature.
@objc(AdminDeviceProofPlugin)
class AdminDeviceProofPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "AdminDeviceProofPlugin"
    let jsName = "AdminDeviceProof"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getOrCreateKey", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signChallenge", returnType: CAPPluginReturnPromise)
    ]

    private let queue = DispatchQueue(label: "PrayerFire.adminDeviceKey", qos: .userInitiated)
    private let domain = "Prayer & Fire administrator device proof v1"

    private struct Unavailable: Error {}

    private func entry(_ account: String) throws -> [String: Any] {
        guard let uuid = UUID(uuidString: account) else { throw Unavailable() }
        let tag = Data(("app.prayerfire.admin-device.v1." + uuid.uuidString.lowercased()).utf8)
        return [
            kSecClass as String: kSecClassKey,
            kSecAttrApplicationTag as String: tag,
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrTokenID as String: kSecAttrTokenIDSecureEnclave
        ]
    }

    private func loadKey(_ account: String, create: Bool) throws -> SecKey {
        let match = try entry(account)
        var found: CFTypeRef?
        var query = match
        query[kSecReturnRef as String] = true
        let status = SecItemCopyMatching(query as CFDictionary, &found)
        if status == errSecSuccess, let found = found, CFGetTypeID(found) == SecKeyGetTypeID() {
            return found as! SecKey
        }
        guard create, status == errSecItemNotFound else { throw Unavailable() }
        var error: Unmanaged<CFError>?
        guard let protection = SecAccessControlCreateWithFlags(
            nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, .privateKeyUsage, &error
        ) else { throw Unavailable() }
        let attrs: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeySizeInBits as String: 256,
            kSecAttrTokenID as String: kSecAttrTokenIDSecureEnclave,
            kSecPrivateKeyAttrs as String: [
                kSecAttrIsPermanent as String: true,
                kSecAttrApplicationTag as String: match[kSecAttrApplicationTag as String]!,
                kSecAttrAccessControl as String: protection
            ]
        ]
        guard let key = SecKeyCreateRandomKey(attrs as CFDictionary, &error) else { throw Unavailable() }
        return key
    }

    private func publicPoint(_ key: SecKey) throws -> Data {
        var error: Unmanaged<CFError>?
        guard let pub = SecKeyCopyPublicKey(key),
              let bytes = SecKeyCopyExternalRepresentation(pub, &error) as Data?,
              bytes.count == 65, bytes.first == 4 else { throw Unavailable() }
        return bytes
    }

    private func deviceID(_ point: Data) -> String {
        SHA256.hash(data: point).map { String(format: "%02x", $0) }.joined()
    }

    @objc func getOrCreateKey(_ call: CAPPluginCall) {
        guard let account = call.getString("account") else { call.reject("admin_device_unavailable"); return }
        queue.async {
            do {
                let point = try self.publicPoint(self.loadKey(account, create: true))
                call.resolve(["deviceId": self.deviceID(point), "publicKey": point.base64EncodedString()])
            } catch { call.reject("admin_device_unavailable") }
        }
    }

    @objc func signChallenge(_ call: CAPPluginCall) {
        guard let account = call.getString("account"),
              let challenge = call.getString("challenge"), challenge.utf8.count <= 512,
              let fields = (try? JSONSerialization.jsonObject(with: Data(challenge.utf8))) as? [String],
              fields.count == 5, fields[0] == domain, UUID(uuidString: account) != nil,
              fields[1].lowercased() == account.lowercased(), UUID(uuidString: fields[2]) != nil,
              fields[4].count == 43,
              fields[4].utf8.allSatisfy({ (48...57).contains($0) || (65...90).contains($0) || (97...122).contains($0) || $0 == 45 || $0 == 95 })
              else { call.reject("admin_device_unavailable"); return }
        queue.async {
            do {
                let key = try self.loadKey(account, create: false)
                guard fields[3] == self.deviceID(try self.publicPoint(key)) else { throw Unavailable() }
                var error: Unmanaged<CFError>?
                guard let signature = SecKeyCreateSignature(
                    key, .ecdsaSignatureMessageX962SHA256, Data(challenge.utf8) as CFData, &error
                ) as Data? else { throw Unavailable() }
                call.resolve(["signature": signature.base64EncodedString()])
            } catch { call.reject("admin_device_unavailable") }
        }
    }
}

@objc(PrayerAudioRoutePlugin)
class PrayerAudioRoutePlugin: CAPPlugin, CAPBridgedPlugin, CNContactViewControllerDelegate {
    let identifier = "PrayerAudioRoutePlugin"
    let jsName = "PrayerAudioRoute"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "prepare", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openNotificationSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "routes", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "select", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reset", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startSystemCall", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "endSystemCall", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestSystemMute", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "completeSystemMute", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "presentContact", returnType: CAPPluginReturnPromise)
    ]

    private let audio = AVAudioSession.sharedInstance()
    // Fixed event names only: no room labels, device names, identities or audio.
    private let audioLifecycle = Logger(subsystem: "org.prayerandfire", category: "PrayerAudioLifecycle")
    private var selectedRoute = "automatic"
    private var voiceAudioPrepared = false

    // Optional native acceptance build only: do not enable in the upload workflow
    // before proving background duplex audio independently of CallKit.
    #if !PF_NO_CALLKIT
    private let callController = CXCallController()
    private var systemCallID: UUID?
    private var reportedSystemConnection = false
    private var pendingMute: CXSetMutedCallAction?
    private lazy var callProvider: CXProvider = {
        let configuration = CXProviderConfiguration()
        configuration.maximumCallGroups = 1
        configuration.maximumCallsPerCallGroup = 1
        configuration.supportsVideo = false
        configuration.includesCallsInRecents = false
        configuration.supportedHandleTypes = [.generic]
        let provider = CXProvider(configuration: configuration)
        provider.setDelegate(self, queue: .main)
        return provider
    }()

    @objc func startSystemCall(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.systemCallID == nil else { call.reject("System call already exists"); return }
            let id = UUID()
            self.systemCallID = id
            _ = self.callProvider
            let handle = CXHandle(type: .generic, value: call.getString("name") ?? "Prayer & Fire")
            self.callController.request(CXTransaction(action: CXStartCallAction(call: id, handle: handle))) { error in
                DispatchQueue.main.async {
                    guard self.systemCallID == id else { call.reject("Room ended"); return }
                    if error != nil {
                        self.systemCallID = nil
                        call.reject("System call unavailable")
                    } else {
                        call.resolve(["id": id.uuidString])
                    }
                }
            }
        }
    }

    @objc func endSystemCall(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let id = self.systemCallID, call.getString("id") == id.uuidString {
                self.finishSystemCall()
                self.callProvider.reportCall(with: id, endedAt: Date(), reason: .remoteEnded)
            }
            call.resolve()
        }
    }

    @objc func requestSystemMute(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let id = self.systemCallID, call.getString("id") == id.uuidString,
                  let muted = call.getBool("muted") else { call.reject("No matching call"); return }
            self.callController.request(CXTransaction(action: CXSetMutedCallAction(call: id, muted: muted))) { error in
                if error != nil { call.reject("Unable to request mute") }
                else { call.resolve() }
            }
        }
    }

    @objc func completeSystemMute(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let action = self.pendingMute, call.getString("actionID") == action.uuid.uuidString {
                self.pendingMute = nil
                if call.getBool("applied") == true { action.fulfill() }
                else { action.fail() }
                call.resolve(["accepted": true])
            } else {
                call.resolve(["accepted": false])
            }
        }
    }

    private func finishSystemCall() {
        pendingMute?.fail()
        pendingMute = nil
        reportedSystemConnection = false
        systemCallID = nil
    }

    func providerDidReset(_ provider: CXProvider) {
        guard let id = systemCallID else { return }
        finishSystemCall()
        notifyListeners("systemCallEnded", data: ["id": id.uuidString])
    }

    func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        guard action.callUUID == systemCallID else { action.fail(); return }
        do {
            try configureVoiceAudio()
            action.fulfill()
        } catch {
            action.fail()
        }
    }

    func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        // WKWebView may have tried to play a remote track before CallKit
        // activated output. Let the web bridge retry without touching mute.
        guard let id = systemCallID else { return }
        audioLifecycle.info("CallKit acquired the audio session")
        if !reportedSystemConnection {
            reportedSystemConnection = true
            provider.reportOutgoingCall(with: id, connectedAt: Date())
        }
        notifyListeners("systemAudioActivated", data: [:])
    }

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        guard action.callUUID == systemCallID else { action.fail(); return }
        finishSystemCall()
        notifyListeners("systemCallEnded", data: ["id": action.callUUID.uuidString])
        action.fulfill()
    }

    func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        guard action.callUUID == systemCallID, pendingMute == nil else { action.fail(); return }
        pendingMute = action
        notifyListeners("systemMute", data: [
            "id": action.callUUID.uuidString, "actionID": action.uuid.uuidString, "muted": action.isMuted
        ])
    }

    func provider(_ provider: CXProvider, timedOutPerforming action: CXAction) {
        if let mute = pendingMute, mute.uuid == action.uuid {
            pendingMute = nil
            notifyListeners("systemMuteTimedOut", data: ["id": mute.callUUID.uuidString])
        }
    }

    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        audioLifecycle.info("CallKit released the audio session")
        if systemCallID == nil {
            clearSelectedAudioRoute()
            voiceAudioPrepared = false
        }
    }

    #else
    private var systemCallID: UUID? { nil }

    @objc func startSystemCall(_ call: CAPPluginCall) {
        call.reject("System calling disabled in this build")
    }

    @objc func endSystemCall(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc func requestSystemMute(_ call: CAPPluginCall) {
        call.reject("No system calling session")
    }

    @objc func completeSystemMute(_ call: CAPPluginCall) {
        call.resolve(["accepted": false])
    }
    #endif

    @objc func presentContact(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let controller = self.bridge?.viewController,
                  controller.presentedViewController == nil,
                  let name = call.getString("name"), !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                call.reject("Unable to open contact editor")
                return
            }
            let contact = CNMutableContact()
            contact.givenName = String(name.prefix(150))
            let editor = CNContactViewController(forNewContact: contact)
            editor.delegate = self
            controller.present(UINavigationController(rootViewController: editor), animated: true) {
                call.resolve()
            }
        }
    }

    func contactViewController(_ viewController: CNContactViewController, didCompleteWith contact: CNContact?) {
        viewController.dismiss(animated: true)
    }

    override func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(routeChanged(_:)),
            name: AVAudioSession.routeChangeNotification, object: audio)
        NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)),
            name: AVAudioSession.interruptionNotification, object: audio)
    }

    @objc private func routeChanged(_ notification: Notification) {
        audioLifecycle.info("Audio output route changed")
        notifyListeners("routeChanged", data: [:])
    }

    @objc private func interrupted(_ notification: Notification) {
        guard let value = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: value) else { return }
        if type == .ended { audioLifecycle.info("Audio interruption ended") }
        else { audioLifecycle.info("Audio interruption began") }
        notifyListeners("interrupted", data: ["ended": type == .ended])
    }

    private func configureVoiceAudio() throws {
        if audio.category != .playAndRecord || audio.mode != .voiceChat {
            try audio.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth])
        }
    }

    private func activateVoiceAudio() throws {
        try configureVoiceAudio()
        // While CallKit owns the call, only CallKit activates the session.
        guard systemCallID == nil else { return }
        try audio.setActive(true)
        voiceAudioPrepared = true
    }

    @objc func openNotificationSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let destination: String
            if #available(iOS 16.0, *) {
                destination = UIApplication.openNotificationSettingsURLString
            } else {
                destination = UIApplication.openSettingsURLString
            }
            guard let url = URL(string: destination) else { call.resolve(["opened": false]); return }
            UIApplication.shared.open(url, options: [:]) { opened in
                call.resolve(["opened": opened])
            }
        }
    }

    @objc func prepare(_ call: CAPPluginCall) {
        do {
            try activateVoiceAudio()
            call.resolve()
        } catch { call.reject("Unable to activate voice audio") }
    }

    private func selectableInputs() -> [AVAudioSessionPortDescription] {
        (audio.availableInputs ?? []).filter {
            $0.portType == .builtInMic || $0.portType == .bluetoothHFP || $0.portType == .bluetoothLE ||
                $0.portType == .headsetMic
        }
    }

    @objc func routes(_ call: CAPPluginCall) {
        let inputs = selectableInputs()
        let outputs = audio.currentRoute.outputs
        var options = [
            ["id": "automatic", "name": "Automatic", "kind": "automatic"]
        ]
        if UIDevice.current.userInterfaceIdiom == .phone &&
            inputs.contains(where: { $0.portType == .builtInMic }) {
            options.append(["id": "phone", "name": "iPhone", "kind": "phone"])
        }
        options.append(["id": "speaker", "name": "Speaker", "kind": "speaker"])
        var seen = Set<String>()
        for input in inputs where input.portType != .builtInMic {
            if seen.insert(input.uid).inserted {
                let kind = input.portType == .headsetMic ? "headphones" : "bluetooth"
                options.append(["id": input.uid, "name": input.portName, "kind": kind])
            }
        }

        var selection = "automatic"
        if selectedRoute == "speaker" && outputs.contains(where: { $0.portType == .builtInSpeaker }) {
            selection = "speaker"
        } else if selectedRoute == "phone" && outputs.contains(where: { $0.portType == .builtInReceiver }) {
            selection = "phone"
        } else if selectedRoute != "automatic" && inputs.contains(where: { $0.uid == selectedRoute }) &&
                    audio.currentRoute.inputs.contains(where: { $0.uid == selectedRoute }) {
            selection = selectedRoute
        }
        let currentOutput = outputs.first.map { output -> String in
            switch output.portType {
            case .builtInReceiver: return "receiver"
            case .builtInSpeaker: return "speaker"
            case .bluetoothHFP, .bluetoothA2DP, .bluetoothLE: return "bluetooth"
            case .headphones, .headsetMic: return "headphones"
            default: return "other"
            }
        } ?? "none"
        call.resolve(["selected": selection, "options": options, "currentOutput": currentOutput])
    }

    @objc func select(_ call: CAPPluginCall) {
        guard let route = call.getString("route") else {
            call.reject("Missing audio route")
            return
        }
        do {
            try activateVoiceAudio()
            if route == "speaker" {
                try audio.setPreferredInput(nil)
                try audio.overrideOutputAudioPort(.speaker)
            } else {
                let input = selectableInputs().first {
                    route == "phone" ? $0.portType == .builtInMic : $0.uid == route
                }
                guard route == "automatic" ||
                      (input != nil && (route != "phone" || UIDevice.current.userInterfaceIdiom == .phone)) else {
                    call.reject("Audio route unavailable")
                    return
                }
                try audio.overrideOutputAudioPort(.none)
                try audio.setPreferredInput(input)
            }
            selectedRoute = route
            call.resolve()
        } catch { call.reject("Unable to switch audio route") }
    }

    private func clearSelectedAudioRoute() {
        if selectedRoute != "automatic" && audio.category == .playAndRecord {
            try? audio.overrideOutputAudioPort(.none)
            try? audio.setPreferredInput(nil)
        }
        selectedRoute = "automatic"
    }

    @objc func reset(_ call: CAPPluginCall) {
        // A signaling retry must not switch a live call off Bluetooth.
        guard systemCallID == nil else { call.resolve(); return }
        clearSelectedAudioRoute()
        if voiceAudioPrepared {
            if (try? audio.setActive(false, options: [.notifyOthersOnDeactivation])) != nil {
                voiceAudioPrepared = false
            }
        }
        call.resolve()
    }
}

#if !PF_NO_CALLKIT
extension PrayerAudioRoutePlugin: CXProviderDelegate {}
#endif
