import AppKit
import WebKit

final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    private let webRoot: URL

    init(webRoot: URL) {
        self.webRoot = webRoot
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let reqURL = urlSchemeTask.request.url,
              reqURL.scheme == "app",
              reqURL.host == "mytodo",
              (urlSchemeTask.request.httpMethod ?? "GET").uppercased() == "GET" else {
            urlSchemeTask.didFailWithError(URLError(.unsupportedURL))
            return
        }

        var relPath = reqURL.path
        if relPath.isEmpty || relPath == "/" {
            relPath = "/index.html"
        }
        while relPath.hasPrefix("/") {
            relPath.removeFirst()
        }

        let baseDir = webRoot.standardizedFileURL.resolvingSymlinksInPath()
        let fileURL = baseDir.appendingPathComponent(relPath).standardizedFileURL.resolvingSymlinksInPath()
        let basePrefix = baseDir.path.hasSuffix("/") ? baseDir.path : baseDir.path + "/"
        guard fileURL.path.hasPrefix(basePrefix),
              (try? fileURL.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true,
              let data = try? Data(contentsOf: fileURL) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }

        let mime = Self.mimeType(for: fileURL.pathExtension)
        let headers: [String: String] = [
            "Content-Type": mime,
            "Content-Length": "\(data.count)",
            "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; media-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Cross-Origin-Resource-Policy": "same-origin",
            "Cache-Control": "no-cache"
        ]

        if let response = HTTPURLResponse(
            url: reqURL,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) {
            urlSchemeTask.didReceive(response)
            urlSchemeTask.didReceive(data)
            urlSchemeTask.didFinish()
        } else {
            urlSchemeTask.didFailWithError(URLError(.cannotParseResponse))
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private static func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "woff2": return "font/woff2"
        case "woff": return "font/woff"
        case "ttf": return "font/ttf"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "ico": return "image/x-icon"
        case "json": return "application/json; charset=utf-8"
        default: return "application/octet-stream"
        }
    }
}

final class DraggableWebView: WKWebView {
    var lastMouseDownEvent: NSEvent?

    override init(frame: CGRect, configuration: WKWebViewConfiguration) {
        super.init(frame: frame, configuration: configuration)
        unregisterDraggedTypes()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        unregisterDraggedTypes()
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool {
        return true
    }

    override func mouseDown(with event: NSEvent) {
        if let win = window, !win.isKeyWindow {
            NSApp.activate(ignoringOtherApps: true)
            win.makeKeyAndOrderFront(nil)
        }
        lastMouseDownEvent = event
        super.mouseDown(with: event)
    }

    override func mouseUp(with event: NSEvent) {
        lastMouseDownEvent = nil
        super.mouseUp(with: event)
    }
}

final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    private weak var target: WKScriptMessageHandler?

    init(target: WKScriptMessageHandler) {
        self.target = target
        super.init()
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

final class TrackpadHapticEngine {
    static let shared = TrackpadHapticEngine()

    private typealias MTDeviceCreateListFunc = @convention(c) () -> Unmanaged<CFArray>?
    private typealias MTDeviceGetMTActuatorFunc = @convention(c) (CFTypeRef) -> Unmanaged<CFTypeRef>?
    private typealias MTActuatorOpenFunc = @convention(c) (CFTypeRef) -> Int32
    private typealias MTActuatorCloseFunc = @convention(c) (CFTypeRef) -> Int32
    private typealias MTActuatorIsOpenFunc = @convention(c) (CFTypeRef) -> Int32
    private typealias MTActuatorActuateFunc = @convention(c) (CFTypeRef, Int32, UInt32, Float, Float) -> Int32

    private let queue = DispatchQueue(label: "com.alirezahaji.mytodo.haptics", qos: .userInteractive)
    private var createList: MTDeviceCreateListFunc?
    private var getActuator: MTDeviceGetMTActuatorFunc?
    private var openActuator: MTActuatorOpenFunc?
    private var closeActuator: MTActuatorCloseFunc?
    private var isOpenActuator: MTActuatorIsOpenFunc?
    private var actuate: MTActuatorActuateFunc?

    private var cachedDevices: [AnyObject] = []
    private var cachedActuators: [CFTypeRef] = []
    private var lastPulseUptime: TimeInterval = 0
    private var lastPulsePriority: Int = 0

    private init() {
        if let handle = dlopen("/System/Library/PrivateFrameworks/MultitouchSupport.framework/MultitouchSupport", RTLD_NOW) {
            if let p = dlsym(handle, "MTDeviceCreateList") {
                createList = unsafeBitCast(p, to: MTDeviceCreateListFunc.self)
            }
            if let p = dlsym(handle, "MTDeviceGetMTActuator") {
                getActuator = unsafeBitCast(p, to: MTDeviceGetMTActuatorFunc.self)
            }
            if let p = dlsym(handle, "MTActuatorOpen") {
                openActuator = unsafeBitCast(p, to: MTActuatorOpenFunc.self)
            }
            if let p = dlsym(handle, "MTActuatorClose") {
                closeActuator = unsafeBitCast(p, to: MTActuatorCloseFunc.self)
            }
            if let p = dlsym(handle, "MTActuatorIsOpen") {
                isOpenActuator = unsafeBitCast(p, to: MTActuatorIsOpenFunc.self)
            }
            if let p = dlsym(handle, "MTActuatorActuate") {
                actuate = unsafeBitCast(p, to: MTActuatorActuateFunc.self)
            }
        }

        NSWorkspace.shared.notificationCenter.addObserver(
            self,
            selector: #selector(handleWake),
            name: NSWorkspace.didWakeNotification,
            object: nil
        )
    }

    @objc private func handleWake() {
        queue.async { [weak self] in
            self?.closeAllLocked()
        }
    }

    private func closeAllLocked() {
        if let closeActuator = closeActuator, let isOpenActuator = isOpenActuator {
            for actuator in cachedActuators {
                if isOpenActuator(actuator) != 0 {
                    _ = closeActuator(actuator)
                }
            }
        }
        cachedActuators.removeAll()
        cachedDevices.removeAll()
    }

    private func ensureActuatorsLocked() -> [CFTypeRef] {
        if !cachedActuators.isEmpty {
            return cachedActuators
        }
        guard let createList = createList,
              let getActuator = getActuator,
              let openActuator = openActuator,
              let isOpenActuator = isOpenActuator,
              let devices = createList()?.takeRetainedValue() as? [AnyObject] else {
            return []
        }

        cachedDevices = devices
        var opened: [CFTypeRef] = []
        for dev in devices {
            if let actuator = getActuator(dev as CFTypeRef)?.takeUnretainedValue() {
                if isOpenActuator(actuator) != 0 || openActuator(actuator) == 0 {
                    opened.append(actuator)
                }
            }
        }
        cachedActuators = opened
        return opened
    }

    func shutdown() {
        queue.sync {
            closeAllLocked()
        }
    }

    func trigger(style: String) {
        let actuationID: Int32
        let pattern: NSHapticFeedbackManager.FeedbackPattern
        let priority: Int
        switch style {
        case "medium":
            actuationID = 4
            pattern = .levelChange
            priority = 3
        case "light":
            actuationID = 2
            pattern = .generic
            priority = 2
        default:
            actuationID = 1
            pattern = .alignment
            priority = 1
        }

        queue.async { [weak self] in
            guard let self = self else { return }
            let now = ProcessInfo.processInfo.systemUptime
            if now - self.lastPulseUptime < 0.026 && priority <= self.lastPulsePriority {
                return
            }
            self.lastPulseUptime = now
            self.lastPulsePriority = priority

            var didActuate = false
            if let actuate = self.actuate {
                var actuators = self.ensureActuatorsLocked()
                for actuator in actuators {
                    if actuate(actuator, actuationID, 0, 0.0, 0.0) == 0 {
                        didActuate = true
                    }
                }
                if !didActuate && !actuators.isEmpty {
                    self.closeAllLocked()
                    actuators = self.ensureActuatorsLocked()
                    for actuator in actuators {
                        if actuate(actuator, actuationID, 0, 0.0, 0.0) == 0 {
                            didActuate = true
                        }
                    }
                }
            }

            if !didActuate {
                DispatchQueue.main.async {
                    NSHapticFeedbackManager.defaultPerformer.perform(pattern, performanceTime: .now)
                }
            }
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
    private var window: NSWindow!
    private var webView: DraggableWebView!
    private var quickNoteHelperProcess: Process?
    private var saveFrameWorkItem: DispatchWorkItem?
    private var lastBlurDispatchUptime: TimeInterval = 0

    private let appSupportDir: URL = {
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let dir = appSupport.appendingPathComponent("myTodo", isDirectory: true)
        try? FileManager.default.createDirectory(
            at: dir,
            withIntermediateDirectories: true,
            attributes: [.posixPermissions: 0o700]
        )
        return dir
    }()

    private lazy var storageFileURL: URL = appSupportDir.appendingPathComponent("task-storage.json")
    private lazy var storageBackupFileURL: URL = appSupportDir.appendingPathComponent("task-storage.bak.json")
    private lazy var windowFrameFileURL: URL = appSupportDir.appendingPathComponent("window-frame.json")

    private func refreshBootstrapUserScript(on userContent: WKUserContentController) {
        let savedJSON = (try? String(contentsOf: storageFileURL, encoding: .utf8)) ?? ""
        let escapedJSON: String = {
            if let data = try? JSONSerialization.data(withJSONObject: [savedJSON]),
               let arrStr = String(data: data, encoding: .utf8),
               arrStr.count >= 2 {
                return String(arrStr.dropFirst().dropLast())
            }
            return "\"\""
        }()

        let bootstrapJS = """
        (function() {
          if (window.location.origin !== 'app://mytodo') return;
          try {
            const diskValue = \(escapedJSON);
            if (diskValue) {
              window.localStorage.setItem('task-storage', diskValue);
            }
          } catch (e) {}

          const origSetItem = Storage.prototype.setItem;
          Storage.prototype.setItem = function(key, value) {
            try {
              origSetItem.call(this, key, value);
            } catch (e) {}
            if (this === window.localStorage && key === 'task-storage') {
              try {
                window.webkit.messageHandlers.storage.postMessage(String(value));
              } catch (e) {}
            }
          };
        })();
        """

        userContent.removeAllUserScripts()
        let preloadScript = WKUserScript(
            source: bootstrapJS,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        userContent.addUserScript(preloadScript)
    }

    private func writePrivateFile(_ data: Data, to url: URL) {
        try? data.write(to: url, options: .atomic)
        try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
    }

    private func scheduleSaveWindowFrame() {
        saveFrameWorkItem?.cancel()
        let item = DispatchWorkItem { [weak self] in
            self?.saveWindowFrameNow()
        }
        saveFrameWorkItem = item
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3, execute: item)
    }

    private func saveWindowFrameNow() {
        saveFrameWorkItem?.cancel()
        saveFrameWorkItem = nil
        guard let window = window else { return }
        let f = window.frame
        let dict: [String: CGFloat] = [
            "x": f.origin.x,
            "y": f.origin.y,
            "width": f.size.width,
            "height": f.size.height
        ]
        if let data = try? JSONSerialization.data(withJSONObject: dict, options: [.prettyPrinted]) {
            writePrivateFile(data, to: windowFrameFileURL)
        }
    }

    private func restoreWindowFrame() -> Bool {
        guard let data = try? Data(contentsOf: windowFrameFileURL),
              let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let x = (dict["x"] as? NSNumber)?.doubleValue,
              let y = (dict["y"] as? NSNumber)?.doubleValue,
              let w = (dict["width"] as? NSNumber)?.doubleValue,
              let h = (dict["height"] as? NSNumber)?.doubleValue,
              x.isFinite, y.isFinite, w.isFinite, h.isFinite,
              w >= 480, h >= 420 else {
            return false
        }
        var savedRect = NSRect(x: x, y: y, width: w, height: h)
        let screens = NSScreen.screens
        if !screens.isEmpty {
            let intersectsAny = screens.contains { $0.visibleFrame.intersects(savedRect) }
            if !intersectsAny, let mainVisible = (NSScreen.main ?? screens.first)?.visibleFrame {
                let clampedW = min(savedRect.width, mainVisible.width)
                let clampedH = min(savedRect.height, mainVisible.height)
                savedRect = NSRect(
                    x: mainVisible.midX - clampedW / 2,
                    y: mainVisible.midY - clampedH / 2,
                    width: clampedW,
                    height: clampedH
                )
            }
        }
        window.setFrame(savedRect, display: true)
        return true
    }

    private func dispatchWebBlurOnce() {
        let now = ProcessInfo.processInfo.systemUptime
        guard now - lastBlurDispatchUptime > 0.08 else { return }
        lastBlurDispatchUptime = now
        webView?.evaluateJavaScript("window.dispatchEvent(new Event('blur'));", completionHandler: nil)
    }

    func windowDidMove(_ notification: Notification) {
        scheduleSaveWindowFrame()
    }

    func windowDidResize(_ notification: Notification) {
        scheduleSaveWindowFrame()
    }

    func windowWillClose(_ notification: Notification) {
        saveWindowFrameNow()
    }

    func windowDidResignKey(_ notification: Notification) {
        scheduleSaveWindowFrame()
        dispatchWebBlurOnce()
    }

    func applicationDidResignActive(_ notification: Notification) {
        saveWindowFrameNow()
        dispatchWebBlurOnce()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMainMenu()

        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        let userContent = WKUserContentController()
        let weakProxy = WeakScriptMessageHandler(target: self)

        refreshBootstrapUserScript(on: userContent)
        userContent.add(weakProxy, name: "storage")
        userContent.add(weakProxy, name: "theme")
        userContent.add(weakProxy, name: "windowDrag")
        userContent.add(weakProxy, name: "zoom")
        userContent.add(weakProxy, name: "haptic")
        config.userContentController = userContent

        let resourceURL = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
        config.setURLSchemeHandler(BundleSchemeHandler(webRoot: resourceURL), forURLScheme: "app")

        let rect = NSRect(x: 0, y: 0, width: 860, height: 720)
        window = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.isReleasedWhenClosed = false
        window.title = "myTodo"
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.isMovableByWindowBackground = false
        window.minSize = NSSize(width: 480, height: 420)
        window.delegate = self

        let darkBg = NSColor(calibratedRed: 0x18 / 255.0, green: 0x22 / 255.0, blue: 0x2d / 255.0, alpha: 1.0)
        window.backgroundColor = darkBg
        window.appearance = NSAppearance(named: .darkAqua)

        if !restoreWindowFrame() {
            if !window.setFrameUsingName("myTodoMainWindow") {
                window.center()
            }
        }
        window.setFrameAutosaveName("myTodoMainWindow")
        saveWindowFrameNow()

        webView = DraggableWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")

        let container = NSView(frame: window.contentView!.bounds)
        container.autoresizingMask = [.width, .height]
        webView.frame = NSRect(
            x: 0,
            y: 0,
            width: container.bounds.width,
            height: container.bounds.height
        )
        container.addSubview(webView)
        window.contentView = container

        DistributedNotificationCenter.default().addObserver(
            self,
            selector: #selector(handleQuickNotePrepend(_:)),
            name: Notification.Name("com.alirezahaji.mytodo.prependTask"),
            object: nil
        )
        DistributedNotificationCenter.default().addObserver(
            self,
            selector: #selector(handleQuickNoteDelete(_:)),
            name: Notification.Name("com.alirezahaji.mytodo.deleteTask"),
            object: nil
        )
        DistributedNotificationCenter.default().addObserver(
            self,
            selector: #selector(handleReloadWeb(_:)),
            name: Notification.Name("com.alirezahaji.mytodo.reloadWeb"),
            object: nil
        )

        launchQuickNoteHelper()

        if let startURL = URL(string: "app://mytodo/index.html") {
            webView.load(URLRequest(url: startURL))
        }

        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(webView)
        NSApp.activate(ignoringOtherApps: true)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        if let url = navigationAction.request.url,
           url.scheme == "app",
           url.host == "mytodo" {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        refreshBootstrapUserScript(on: webView.configuration.userContentController)
        if let startURL = URL(string: "app://mytodo/index.html") {
            webView.load(URLRequest(url: startURL))
        }
    }

    private func launchQuickNoteHelper() {
        if let existing = quickNoteHelperProcess, existing.isRunning {
            return
        }
        guard let execURL = Bundle.main.executableURL else { return }
        let helperURL = execURL.deletingLastPathComponent().appendingPathComponent("myTodoQuickNote")
        guard FileManager.default.isExecutableFile(atPath: helperURL.path) else { return }

        let proc = Process()
        proc.executableURL = helperURL
        proc.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async {
                self?.quickNoteHelperProcess = nil
            }
        }
        try? proc.run()
        quickNoteHelperProcess = proc
    }

    func applicationWillTerminate(_ notification: Notification) {
        saveWindowFrameNow()
        TrackpadHapticEngine.shared.shutdown()
        if let proc = quickNoteHelperProcess, proc.isRunning {
            proc.terminate()
        }
    }

    @objc private func handleReloadWeb(_ note: Notification) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let webView = self.webView else { return }
            self.refreshBootstrapUserScript(on: webView.configuration.userContentController)
            webView.reloadFromOrigin()
        }
    }

    @objc private func handleQuickNotePrepend(_ note: Notification) {
        let rawText = (note.userInfo?["text"] as? String) ?? (note.object as? String) ?? ""
        let rawId = (note.userInfo?["id"] as? String) ?? ""
        let trimmed = rawText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }

        DispatchQueue.main.async { [weak self] in
            guard let webView = self?.webView,
                  webView.url?.scheme == "app",
                  webView.url?.host == "mytodo" else { return }
            webView.callAsyncJavaScript(
                "if (typeof window.__myTodoPrependTask === 'function') { window.__myTodoPrependTask(text, id); }",
                arguments: ["text": trimmed, "id": rawId],
                in: nil,
                in: .page,
                completionHandler: nil
            )
        }
    }

    @objc private func handleQuickNoteDelete(_ note: Notification) {
        let rawId = (note.userInfo?["id"] as? String) ?? (note.object as? String) ?? ""
        guard !rawId.isEmpty else { return }

        DispatchQueue.main.async { [weak self] in
            guard let webView = self?.webView,
                  webView.url?.scheme == "app",
                  webView.url?.host == "mytodo" else { return }
            webView.callAsyncJavaScript(
                "if (typeof window.__myTodoDeleteTask === 'function') { window.__myTodoDeleteTask(id); }",
                arguments: ["id": rawId],
                in: nil,
                in: .page,
                completionHandler: nil
            )
        }
    }

    @objc private func triggerQuickNoteFromMenu() {
        launchQuickNoteHelper()
        DistributedNotificationCenter.default().postNotificationName(
            Notification.Name("com.alirezahaji.mytodo.toggleQuickNote"),
            object: nil,
            userInfo: nil,
            deliverImmediately: true
        )
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.protocol == "app",
              message.frameInfo.securityOrigin.host == "mytodo" else {
            return
        }

        if message.name == "storage", let jsonString = message.body as? String {
            guard let data = jsonString.data(using: .utf8),
                  let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let state = parsed["state"] as? [String: Any],
                  state["tasks"] is [[String: Any]] else {
                return
            }
            if FileManager.default.fileExists(atPath: storageFileURL.path),
               let prevData = try? Data(contentsOf: storageFileURL) {
                writePrivateFile(prevData, to: storageBackupFileURL)
            }
            writePrivateFile(data, to: storageFileURL)
            refreshBootstrapUserScript(on: userContentController)
        } else if message.name == "theme", let isDark = message.body as? Bool {
            if isDark {
                self.window.appearance = NSAppearance(named: .darkAqua)
                self.window.backgroundColor = NSColor(calibratedRed: 0x18 / 255.0, green: 0x22 / 255.0, blue: 0x2d / 255.0, alpha: 1.0)
            } else {
                self.window.appearance = NSAppearance(named: .aqua)
                self.window.backgroundColor = NSColor.white
            }
        } else if message.name == "windowDrag" {
            guard let event = self.webView.lastMouseDownEvent,
                  event.type == .leftMouseDown,
                  (NSEvent.pressedMouseButtons & 1) != 0,
                  ProcessInfo.processInfo.systemUptime - event.timestamp < 0.25 else {
                self.webView.lastMouseDownEvent = nil
                return
            }
            self.webView.lastMouseDownEvent = nil
            self.window.performDrag(with: event)
        } else if message.name == "zoom", let scale = message.body as? Double {
            guard scale.isFinite else { return }
            self.webView.pageZoom = CGFloat(min(1.8, max(0.7, scale)))
        } else if message.name == "haptic" {
            let style = (message.body as? String) ?? "selection"
            TrackpadHapticEngine.shared.trigger(style: style)
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            window.makeKeyAndOrderFront(nil)
            window.makeFirstResponder(webView)
            NSApp.activate(ignoringOtherApps: true)
        }
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return false
    }

    private func setupMainMenu() {
        let mainMenu = NSMenu()

        // App Menu
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenuItem.submenu = appMenu
        appMenu.addItem(withTitle: "About myTodo", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        let quickNoteMenuItem = appMenu.addItem(withTitle: "Quick Note at Cursor", action: #selector(triggerQuickNoteFromMenu), keyEquivalent: "n")
        quickNoteMenuItem.target = self
        quickNoteMenuItem.keyEquivalentModifierMask = [.control, .option]
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Hide myTodo", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Quit myTodo", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        // Edit Menu
        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "Edit")
        editMenuItem.submenu = editMenu
        editMenu.addItem(withTitle: "Undo", action: #selector(triggerWebUndo), keyEquivalent: "z")
        let redoItem = editMenu.addItem(withTitle: "Redo", action: #selector(triggerWebRedo), keyEquivalent: "z")
        redoItem.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")

        // View Menu (Zoom shortcuts & Privacy Redaction)
        let viewMenuItem = NSMenuItem()
        mainMenu.addItem(viewMenuItem)
        let viewMenu = NSMenu(title: "View")
        viewMenuItem.submenu = viewMenu
        viewMenu.addItem(withTitle: "Toggle Privacy Mode", action: #selector(triggerPrivacyToggle), keyEquivalent: "b")
        viewMenu.addItem(NSMenuItem.separator())
        viewMenu.addItem(withTitle: "Zoom In", action: #selector(triggerZoomIn), keyEquivalent: "=")
        let zoomInPlus = viewMenu.addItem(withTitle: "Zoom In", action: #selector(triggerZoomIn), keyEquivalent: "+")
        zoomInPlus.keyEquivalentModifierMask = [.command]
        zoomInPlus.isAlternate = true
        viewMenu.addItem(withTitle: "Zoom Out", action: #selector(triggerZoomOut), keyEquivalent: "-")
        viewMenu.addItem(withTitle: "Actual Size", action: #selector(triggerZoomReset), keyEquivalent: "0")

        // Window Menu
        let windowMenuItem = NSMenuItem()
        mainMenu.addItem(windowMenuItem)
        let windowMenu = NSMenu(title: "Window")
        windowMenuItem.submenu = windowMenu
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")

        NSApp.mainMenu = mainMenu
    }

    @objc private func triggerWebUndo() {
        let js = "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', metaKey: true, bubbles: true }));"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    @objc private func triggerWebRedo() {
        let js = "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', metaKey: true, shiftKey: true, bubbles: true }));"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    @objc private func triggerPrivacyToggle() {
        let js = "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', metaKey: true, bubbles: true }));"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    @objc private func triggerZoomIn() {
        let js = "window.dispatchEvent(new KeyboardEvent('keydown', { key: '=', code: 'Equal', metaKey: true, bubbles: true }));"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    @objc private func triggerZoomOut() {
        let js = "window.dispatchEvent(new KeyboardEvent('keydown', { key: '-', code: 'Minus', metaKey: true, bubbles: true }));"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    @objc private func triggerZoomReset() {
        let js = "window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', code: 'Digit0', metaKey: true, bubbles: true }));"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
