import AppKit
import WebKit

final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    private let webRoot: URL

    init(webRoot: URL) {
        self.webRoot = webRoot
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let reqURL = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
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
              let data = try? Data(contentsOf: fileURL) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }

        let mime = Self.mimeType(for: fileURL.pathExtension)
        let headers: [String: String] = [
            "Content-Type": mime,
            "Content-Length": "\(data.count)",
            "X-Content-Type-Options": "nosniff",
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
}

final class TrackpadHapticEngine {
    static let shared = TrackpadHapticEngine()

    private typealias MTDeviceCreateListFunc = @convention(c) () -> Unmanaged<CFArray>?
    private typealias MTDeviceGetMTActuatorFunc = @convention(c) (CFTypeRef) -> CFTypeRef?
    private typealias MTActuatorOpenFunc = @convention(c) (CFTypeRef) -> Int32
    private typealias MTActuatorCloseFunc = @convention(c) (CFTypeRef) -> Int32
    private typealias MTActuatorIsOpenFunc = @convention(c) (CFTypeRef) -> Bool
    private typealias MTActuatorActuateFunc = @convention(c) (CFTypeRef, Int32, UInt32, Float, Float) -> Int32

    private var createList: MTDeviceCreateListFunc?
    private var getActuator: MTDeviceGetMTActuatorFunc?
    private var openActuator: MTActuatorOpenFunc?
    private var closeActuator: MTActuatorCloseFunc?
    private var isOpenActuator: MTActuatorIsOpenFunc?
    private var actuate: MTActuatorActuateFunc?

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
    }

    func trigger(style: String) {
        let actuationID: Int32
        let pattern: NSHapticFeedbackManager.FeedbackPattern
        switch style {
        case "medium":
            actuationID = 4
            pattern = .levelChange
        case "light":
            actuationID = 6
            pattern = .generic
        default:
            actuationID = 3
            pattern = .alignment
        }

        var didActuate = false
        if let createList = createList,
           let getActuator = getActuator,
           let openActuator = openActuator,
           let closeActuator = closeActuator,
           let isOpenActuator = isOpenActuator,
           let actuate = actuate,
           let devices = createList()?.takeRetainedValue() as? [AnyObject] {
            for dev in devices {
                if let actuator = getActuator(dev as CFTypeRef) {
                    let wasOpen = isOpenActuator(actuator)
                    if !wasOpen {
                        _ = openActuator(actuator)
                    }
                    if actuate(actuator, actuationID, 0, 0.0, 0.0) == 0 {
                        didActuate = true
                    }
                    if !wasOpen {
                        _ = closeActuator(actuator)
                    }
                }
            }
        }

        if !didActuate {
            NSHapticFeedbackManager.defaultPerformer.perform(pattern, performanceTime: .now)
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, NSWindowDelegate {
    private var window: NSWindow!
    private var webView: DraggableWebView!
    private var quickNoteHelperProcess: Process?

    private let storageFileURL: URL = {
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let dir = appSupport.appendingPathComponent("myTodo", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("task-storage.json")
    }()

    private let windowFrameFileURL: URL = {
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let dir = appSupport.appendingPathComponent("myTodo", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("window-frame.json")
    }()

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
            if (key === 'task-storage') {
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

    private func saveWindowFrame() {
        guard let window = window else { return }
        let f = window.frame
        let dict: [String: CGFloat] = [
            "x": f.origin.x,
            "y": f.origin.y,
            "width": f.size.width,
            "height": f.size.height
        ]
        if let data = try? JSONSerialization.data(withJSONObject: dict, options: [.prettyPrinted]) {
            try? data.write(to: windowFrameFileURL, options: .atomic)
        }
    }

    private func restoreWindowFrame() -> Bool {
        guard let data = try? Data(contentsOf: windowFrameFileURL),
              let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let x = (dict["x"] as? NSNumber)?.doubleValue,
              let y = (dict["y"] as? NSNumber)?.doubleValue,
              let w = (dict["width"] as? NSNumber)?.doubleValue,
              let h = (dict["height"] as? NSNumber)?.doubleValue,
              w >= 320, h >= 260 else {
            return false
        }
        let savedRect = NSRect(x: x, y: y, width: w, height: h)
        window.setFrame(savedRect, display: true)
        return true
    }

    func windowDidMove(_ notification: Notification) {
        saveWindowFrame()
    }

    func windowDidResize(_ notification: Notification) {
        saveWindowFrame()
    }

    func windowWillClose(_ notification: Notification) {
        saveWindowFrame()
    }

    func windowDidResignKey(_ notification: Notification) {
        saveWindowFrame()
        webView?.evaluateJavaScript("window.dispatchEvent(new Event('blur'));", completionHandler: nil)
    }

    func applicationDidResignActive(_ notification: Notification) {
        saveWindowFrame()
        webView?.evaluateJavaScript("window.dispatchEvent(new Event('blur'));", completionHandler: nil)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMainMenu()

        let config = WKWebViewConfiguration()
        let userContent = WKUserContentController()

        refreshBootstrapUserScript(on: userContent)
        userContent.add(self, name: "storage")
        userContent.add(self, name: "theme")
        userContent.add(self, name: "windowDrag")
        userContent.add(self, name: "zoom")
        userContent.add(self, name: "haptic")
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
        saveWindowFrame()

        webView = DraggableWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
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

    private func launchQuickNoteHelper() {
        guard let execURL = Bundle.main.executableURL else { return }
        let helperURL = execURL.deletingLastPathComponent().appendingPathComponent("myTodoQuickNote")
        guard FileManager.default.isExecutableFile(atPath: helperURL.path) else { return }

        let proc = Process()
        proc.executableURL = helperURL
        try? proc.run()
        quickNoteHelperProcess = proc
    }

    func applicationWillTerminate(_ notification: Notification) {
        saveWindowFrame()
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

        guard let data = try? JSONSerialization.data(withJSONObject: [trimmed, rawId]),
              let arrString = String(data: data, encoding: .utf8),
              arrString.count >= 2 else {
            return
        }
        let argsInside = String(arrString.dropFirst().dropLast())
        let js = """
        (function() {
          if (typeof window.__myTodoPrependTask === 'function') {
            window.__myTodoPrependTask(\(argsInside));
            return true;
          }
          return false;
        })();
        """
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    @objc private func handleQuickNoteDelete(_ note: Notification) {
        let rawId = (note.userInfo?["id"] as? String) ?? (note.object as? String) ?? ""
        let rawText = (note.userInfo?["text"] as? String) ?? ""
        guard !rawId.isEmpty || !rawText.isEmpty else { return }

        guard let data = try? JSONSerialization.data(withJSONObject: [rawId, rawText]),
              let arrString = String(data: data, encoding: .utf8),
              arrString.count >= 2 else {
            return
        }
        let argsInside = String(arrString.dropFirst().dropLast())
        let js = """
        (function() {
          if (typeof window.__myTodoDeleteTask === 'function') {
            window.__myTodoDeleteTask(\(argsInside));
            return true;
          }
          return false;
        })();
        """
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    @objc private func triggerQuickNoteFromMenu() {
        DistributedNotificationCenter.default().postNotificationName(
            Notification.Name("com.alirezahaji.mytodo.toggleQuickNote"),
            object: nil,
            userInfo: nil,
            deliverImmediately: true
        )
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "storage", let jsonString = message.body as? String {
            try? jsonString.write(to: storageFileURL, atomically: true, encoding: .utf8)
        } else if message.name == "theme", let isDark = message.body as? Bool {
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                if isDark {
                    self.window.appearance = NSAppearance(named: .darkAqua)
                    self.window.backgroundColor = NSColor(calibratedRed: 0x18 / 255.0, green: 0x22 / 255.0, blue: 0x2d / 255.0, alpha: 1.0)
                } else {
                    self.window.appearance = NSAppearance(named: .aqua)
                    self.window.backgroundColor = NSColor.white
                }
            }
        } else if message.name == "windowDrag" {
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                if let event = self.webView.lastMouseDownEvent {
                    self.window.performDrag(with: event)
                } else if let current = NSApp.currentEvent {
                    self.window.performDrag(with: current)
                }
            }
        } else if message.name == "zoom", let scale = message.body as? Double {
            DispatchQueue.main.async { [weak self] in
                self?.webView.pageZoom = CGFloat(scale)
            }
        } else if message.name == "haptic" {
            let style = (message.body as? String) ?? "selection"
            TrackpadHapticEngine.shared.trigger(style: style)
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            window.makeKeyAndOrderFront(nil)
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
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")

        // View Menu (Zoom shortcuts & Privacy Blur)
        let viewMenuItem = NSMenuItem()
        mainMenu.addItem(viewMenuItem)
        let viewMenu = NSMenu(title: "View")
        viewMenuItem.submenu = viewMenu
        viewMenu.addItem(withTitle: "Toggle Privacy Blur", action: #selector(triggerPrivacyToggle), keyEquivalent: "b")
        viewMenu.addItem(NSMenuItem.separator())
        viewMenu.addItem(withTitle: "Zoom In", action: #selector(triggerZoomIn), keyEquivalent: "=")
        let zoomInPlus = viewMenu.addItem(withTitle: "Zoom In (+)", action: #selector(triggerZoomIn), keyEquivalent: "+")
        zoomInPlus.keyEquivalentModifierMask = [.command]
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
        let js = "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true }));"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    @objc private func triggerPrivacyToggle() {
        let js = "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    @objc private func triggerZoomIn() {
        let js = "window.dispatchEvent(new KeyboardEvent('keydown', { key: '=', ctrlKey: true, bubbles: true }));"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    @objc private func triggerZoomOut() {
        let js = "window.dispatchEvent(new KeyboardEvent('keydown', { key: '-', ctrlKey: true, bubbles: true }));"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    @objc private func triggerZoomReset() {
        let js = "window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', ctrlKey: true, bubbles: true }));"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
