import AppKit
import Carbon.HIToolbox

private var globalHotKeyHandlerUPP: EventHandlerUPP?
private weak var globalQuickNoteDelegate: QuickNoteAppDelegate?

struct SessionNoteItem {
    let id: String
    let text: String
}

class FlippedCardView: NSView {
    override var isFlipped: Bool { true }
}

final class SessionNoteRowView: FlippedCardView {
    let item: SessionNoteItem
    let isRTL: Bool
    var onDelete: ((SessionNoteItem) -> Void)?
    var onBeginSwipe: ((String) -> Void)?

    private let redDeleteBar = FlippedCardView()
    private let redDeleteLabel = NSTextField(labelWithString: "")
    private let contentContainer = FlippedCardView()
    private let checkLabel = NSTextField(labelWithString: "✓")
    private let noteLabel = NSTextField(labelWithString: "")
    private let hoverDeleteButton = NSButton()

    private static var activeSwipeItemID: String?
    private static var activeSwipeDeleted = false
    private static var lastScrollTime: TimeInterval = 0
    private static var cooldownUntil: TimeInterval = 0

    private var trackingArea: NSTrackingArea?
    private var isHovered = false
    private var swipeOffset: CGFloat = 0
    private var isSwipeOpen = false
    private var startedOpen = false
    private var isDeleting = false
    private var snapTimer: Timer?

    private let maxSwipeWidth: CGFloat = 220
    private let snapSwipeWidth: CGFloat = 66

    init(frame frameRect: NSRect, item: SessionNoteItem, isRTL: Bool) {
        self.item = item
        self.isRTL = isRTL
        super.init(frame: frameRect)
        setupViews()
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    private func setupViews() {
        wantsLayer = true
        layer?.masksToBounds = true
        layer?.cornerRadius = 7

        // Background red iOS delete bar on the right side
        redDeleteBar.wantsLayer = true
        redDeleteBar.layer?.backgroundColor = NSColor(calibratedRed: 0.93, green: 0.26, blue: 0.26, alpha: 1.0).cgColor
        redDeleteBar.layer?.cornerRadius = 6
        redDeleteBar.isHidden = true

        redDeleteLabel.stringValue = isRTL ? "🗑 حذف" : "🗑 Delete"
        redDeleteLabel.font = NSFont.systemFont(ofSize: 11.5, weight: .semibold)
        redDeleteLabel.textColor = .white
        redDeleteLabel.alignment = .center
        redDeleteLabel.backgroundColor = .clear
        redDeleteLabel.isBezeled = false
        redDeleteLabel.isEditable = false
        redDeleteLabel.isSelectable = false
        redDeleteBar.addSubview(redDeleteLabel)

        let redClick = NSClickGestureRecognizer(target: self, action: #selector(handleDeleteTriggered))
        redDeleteBar.addGestureRecognizer(redClick)
        addSubview(redDeleteBar)

        // Foreground row content
        contentContainer.wantsLayer = true
        contentContainer.layer?.backgroundColor = NSColor(calibratedRed: 0x16 / 255.0, green: 0x20 / 255.0, blue: 0x2b / 255.0, alpha: 1.0).cgColor
        contentContainer.layer?.cornerRadius = 6
        addSubview(contentContainer)

        checkLabel.font = NSFont.systemFont(ofSize: 11.5, weight: .bold)
        checkLabel.textColor = NSColor(calibratedRed: 0.35, green: 0.82, blue: 0.58, alpha: 0.95)
        checkLabel.alignment = .center
        contentContainer.addSubview(checkLabel)

        noteLabel.stringValue = item.text
        noteLabel.font = NSFont.systemFont(ofSize: 13, weight: .regular)
        noteLabel.textColor = NSColor.white.withAlphaComponent(0.85)
        noteLabel.lineBreakMode = .byTruncatingTail
        noteLabel.maximumNumberOfLines = 1
        noteLabel.alignment = isRTL ? .right : .left
        noteLabel.baseWritingDirection = isRTL ? .rightToLeft : .leftToRight
        contentContainer.addSubview(noteLabel)

        hoverDeleteButton.bezelStyle = .regularSquare
        hoverDeleteButton.isBordered = false
        hoverDeleteButton.title = ""
        if let img = NSImage(systemSymbolName: "trash", accessibilityDescription: "Delete") {
            let cfg = NSImage.SymbolConfiguration(pointSize: 11.5, weight: .medium)
            hoverDeleteButton.image = img.withSymbolConfiguration(cfg)
        }
        hoverDeleteButton.contentTintColor = NSColor(calibratedRed: 0.96, green: 0.42, blue: 0.42, alpha: 0.92)
        hoverDeleteButton.target = self
        hoverDeleteButton.action = #selector(handleDeleteTriggered)
        hoverDeleteButton.isHidden = true
        hoverDeleteButton.toolTip = isRTL ? "حذف" : "Delete"
        contentContainer.addSubview(hoverDeleteButton)

        layoutRowSubviews()
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let existing = trackingArea {
            removeTrackingArea(existing)
        }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        trackingArea = area
    }

    override func mouseEntered(with event: NSEvent) {
        isHovered = true
        updateHoverVisuals()
    }

    override func mouseExited(with event: NSEvent) {
        isHovered = false
        updateHoverVisuals()
    }

    private func updateHoverVisuals() {
        let showTrash = isHovered && swipeOffset < 6
        hoverDeleteButton.isHidden = !showTrash
        if isHovered && swipeOffset == 0 {
            contentContainer.layer?.backgroundColor = NSColor(calibratedRed: 0x1e / 255.0, green: 0x2b / 255.0, blue: 0x39 / 255.0, alpha: 1.0).cgColor
        } else {
            contentContainer.layer?.backgroundColor = NSColor(calibratedRed: 0x16 / 255.0, green: 0x20 / 255.0, blue: 0x2b / 255.0, alpha: 1.0).cgColor
        }
    }

    private func layoutRowSubviews() {
        let w = bounds.width
        let h = bounds.height

        if swipeOffset > 1 {
            redDeleteBar.isHidden = false
            let barW = max(0, round(swipeOffset))
            redDeleteBar.frame = NSRect(x: w - barW - 6, y: 2, width: barW, height: h - 4)
            redDeleteLabel.frame = NSRect(x: 2, y: (h - 4 - 16) / 2, width: max(0, barW - 4), height: 16)
            redDeleteLabel.alphaValue = min(1.0, max(0.0, (swipeOffset - 18) / 28))
        } else {
            redDeleteBar.isHidden = true
        }

        contentContainer.frame = NSRect(x: -round(swipeOffset), y: 1, width: w, height: h - 2)

        if isRTL {
            checkLabel.frame = NSRect(x: w - 27, y: 6, width: 14, height: 16)
            hoverDeleteButton.frame = NSRect(x: 10, y: 4, width: 20, height: 20)
            let leftMargin: CGFloat = (!hoverDeleteButton.isHidden) ? 34 : 14
            noteLabel.frame = NSRect(x: leftMargin, y: 5, width: w - leftMargin - 34, height: 18)
        } else {
            checkLabel.frame = NSRect(x: 13, y: 6, width: 14, height: 16)
            hoverDeleteButton.frame = NSRect(x: w - 30, y: 4, width: 20, height: 20)
            let rightMargin: CGFloat = (!hoverDeleteButton.isHidden) ? 34 : 14
            noteLabel.frame = NSRect(x: 34, y: 5, width: w - 34 - rightMargin, height: 18)
        }
    }

    override func scrollWheel(with event: NSEvent) {
        guard !isDeleting else { return }
        let dx = event.scrollingDeltaX
        let dy = event.scrollingDeltaY
        guard abs(dx) > abs(dy) && abs(dx) > 0.3 else {
            super.scrollWheel(with: event)
            return
        }

        let now = ProcessInfo.processInfo.systemUptime
        let isNewGesture = (event.phase == .began) || (event.momentumPhase == [] && (now - Self.lastScrollTime >= 0.16) && now >= Self.cooldownUntil)
        Self.lastScrollTime = now

        if isNewGesture {
            Self.activeSwipeItemID = item.id
            Self.activeSwipeDeleted = false
            startedOpen = isSwipeOpen
        } else {
            if Self.activeSwipeDeleted || now < Self.cooldownUntil {
                return
            }
            if let activeID = Self.activeSwipeItemID, activeID != item.id {
                return
            }
            if Self.activeSwipeItemID == nil {
                Self.activeSwipeItemID = item.id
            }
        }

        if event.momentumPhase != [] && swipeOffset >= snapSwipeWidth {
            return
        }

        let gain: CGFloat = swipeOffset < snapSwipeWidth ? 0.85 : 0.55
        let pullLeft = -dx * (event.hasPreciseScrollingDeltas ? gain : 5.0)
        if swipeOffset == 0 && pullLeft > 0 {
            startedOpen = false
            onBeginSwipe?(item.id)
        }

        let next = max(0, min(maxSwipeWidth, swipeOffset + pullLeft))
        let fullDeleteThreshold: CGFloat = startedOpen ? 115 : 132
        if next >= fullDeleteThreshold && pullLeft > 0 {
            isDeleting = true
            Self.activeSwipeDeleted = true
            Self.cooldownUntil = now + 0.36
            snapTimer?.invalidate()
            swipeOffset = bounds.width
            layoutRowSubviews()
            handleDeleteTriggered()
            return
        }

        if !isSwipeOpen && next >= 44 {
            isSwipeOpen = true
            NSHapticFeedbackManager.defaultPerformer.perform(.levelChange, performanceTime: .now)
        } else if isSwipeOpen && next < 26 {
            isSwipeOpen = false
            NSHapticFeedbackManager.defaultPerformer.perform(.generic, performanceTime: .now)
        }

        swipeOffset = next
        updateHoverVisuals()
        layoutRowSubviews()

        snapTimer?.invalidate()
        if event.phase == .ended || event.phase == .cancelled {
            finishSwipeGesture()
        } else {
            snapTimer = Timer.scheduledTimer(withTimeInterval: 0.12, repeats: false) { [weak self] _ in
                self?.finishSwipeGesture()
            }
        }
    }

    private func finishSwipeGesture() {
        guard !isDeleting else { return }
        snapTimer?.invalidate()
        if isSwipeOpen || swipeOffset >= 38 {
            isSwipeOpen = true
            startedOpen = true
            swipeOffset = snapSwipeWidth
        } else {
            isSwipeOpen = false
            startedOpen = false
            swipeOffset = 0
        }
        updateHoverVisuals()
        layoutRowSubviews()
    }

    func closeSwipeIfNeeded() {
        guard swipeOffset > 0 else { return }
        snapTimer?.invalidate()
        isSwipeOpen = false
        swipeOffset = 0
        updateHoverVisuals()
        layoutRowSubviews()
    }

    @objc private func handleDeleteTriggered() {
        NSHapticFeedbackManager.defaultPerformer.perform(.levelChange, performanceTime: .now)
        onDelete?(item)
    }
}

final class QuickNotePanel: NSPanel {
    var onEscape: (() -> Void)?

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    override func cancelOperation(_ sender: Any?) {
        onEscape?()
    }

    override func sendEvent(_ event: NSEvent) {
        if event.type == .keyDown && event.keyCode == 53 {
            if let tv = firstResponder as? NSTextView, tv.hasMarkedText() {
                super.sendEvent(event)
                return
            }
            onEscape?()
            return
        }
        super.sendEvent(event)
    }
}

final class QuickNoteTextView: NSTextView {
    var onSubmit: (() -> Void)?
    var onCancel: (() -> Void)?
    var onTextChange: (() -> Void)?
    var isRTLMode: Bool = true

    private let noteFont = NSFont.systemFont(ofSize: 14, weight: .medium)

    func applyBrightTextStyling() {
        guard !hasMarkedText() else { return }
        appearance = NSAppearance(named: .darkAqua)
        drawsBackground = false
        backgroundColor = .clear
        font = noteFont
        textColor = .white
        insertionPointColor = NSColor(calibratedRed: 0.38, green: 0.68, blue: 1.0, alpha: 1.0)

        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = isRTLMode ? .right : .left
        paragraph.baseWritingDirection = isRTLMode ? .rightToLeft : .leftToRight

        alignment = isRTLMode ? .right : .left
        baseWritingDirection = isRTLMode ? .rightToLeft : .leftToRight

        selectedTextAttributes = [
            .backgroundColor: NSColor(calibratedRed: 0.25, green: 0.48, blue: 0.85, alpha: 0.55),
            .foregroundColor: NSColor.white
        ]
        typingAttributes = [
            .font: noteFont,
            .foregroundColor: NSColor.white,
            .paragraphStyle: paragraph
        ]
        if let storage = textStorage, storage.length > 0 {
            storage.beginEditing()
            storage.addAttributes(
                [
                    .font: noteFont,
                    .foregroundColor: NSColor.white,
                    .paragraphStyle: paragraph
                ],
                range: NSRange(location: 0, length: storage.length)
            )
            storage.endEditing()
        }
    }

    override func didChangeText() {
        super.didChangeText()
        applyBrightTextStyling()
        onTextChange?()
    }

    override func keyDown(with event: NSEvent) {
        if hasMarkedText() {
            super.keyDown(with: event)
            return
        }
        if event.keyCode == 53 { // Escape
            onCancel?()
            return
        }
        let isReturn = event.keyCode == 36 || event.keyCode == 76
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        if isReturn && !flags.contains(.shift) {
            onSubmit?()
            return
        }
        super.keyDown(with: event)
    }

    override func doCommand(by selector: Selector) {
        if selector == #selector(NSResponder.cancelOperation(_:)) {
            onCancel?()
            return
        }
        if selector == #selector(NSResponder.insertNewline(_:)) {
            if let event = NSApp.currentEvent,
               event.modifierFlags.intersection(.deviceIndependentFlagsMask).contains(.shift) {
                super.insertNewlineIgnoringFieldEditor(nil)
                return
            }
            onSubmit?()
            return
        }
        super.doCommand(by: selector)
    }
}

final class QuickNoteAppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, NSTextViewDelegate {
    private var quickNotePanel: QuickNotePanel!
    private var cardView: FlippedCardView!
    private var dotView: NSView!
    private var enterHintField: NSTextField!
    private var placeholderField: NSTextField!
    private var scrollView: NSScrollView!
    private var textView: QuickNoteTextView!
    private var dividerView: NSView!
    private var sessionListContainer: FlippedCardView!
    private var sessionRowViews: [SessionNoteRowView] = []

    private var hotKeyRef: EventHotKeyRef?
    private var eventHandlerRef: EventHandlerRef?
    private var globalMouseMonitor: Any?
    private var localMouseMonitor: Any?
    private var parentExitSource: DispatchSourceProcess?
    private var lockFileDescriptor: Int32 = -1
    private var lastToggleTimestamp: TimeInterval = 0
    private var previousFrontmostApp: NSRunningApplication?

    private var sessionSubmittedNotes: [SessionNoteItem] = []
    private var sessionRowsDirty: Bool = false
    private var isRTL: Bool = true
    private let parentPID: pid_t = getppid()

    private let panelWidth: CGFloat = 350
    private let minInputBarHeight: CGFloat = 46
    private let maxInputBarHeight: CGFloat = 100
    private let sessionRowHeight: CGFloat = 28
    private let maxVisibleSessionRows: Int = 6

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
    private lazy var lockFileURL: URL = appSupportDir.appendingPathComponent("quicknote.lock")

    private func acquireSingleInstanceLock() -> Bool {
        let fd = open(lockFileURL.path, O_CREAT | O_RDWR, 0o600)
        guard fd >= 0 else { return false }
        if flock(fd, LOCK_EX | LOCK_NB) != 0 {
            close(fd)
            return false
        }
        lockFileDescriptor = fd
        return true
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard acquireSingleInstanceLock() else {
            NSApp.terminate(nil)
            return
        }
        setupEditMenu()
        setupQuickNotePanel()
        registerGlobalQuickNoteHotKey()
        installPersistentMonitors()
        startParentExitMonitor()
        DistributedNotificationCenter.default().addObserver(
            self,
            selector: #selector(handleToggleNotification(_:)),
            name: Notification.Name("com.alirezahaji.mytodo.toggleQuickNote"),
            object: nil
        )
    }

    func applicationWillTerminate(_ notification: Notification) {
        removeGlobalMouseMonitor()
        if let m = localMouseMonitor {
            NSEvent.removeMonitor(m)
            localMouseMonitor = nil
        }
        if let hk = hotKeyRef {
            UnregisterEventHotKey(hk)
            hotKeyRef = nil
        }
        if let eh = eventHandlerRef {
            RemoveEventHandler(eh)
            eventHandlerRef = nil
        }
        parentExitSource?.cancel()
        parentExitSource = nil
        if lockFileDescriptor >= 0 {
            flock(lockFileDescriptor, LOCK_UN)
            close(lockFileDescriptor)
            lockFileDescriptor = -1
        }
    }

    @objc private func handleToggleNotification(_ note: Notification) {
        DispatchQueue.main.async { [weak self] in
            self?.toggleQuickNotePanel()
        }
    }

    private func startParentExitMonitor() {
        guard parentPID > 1 else { return }
        if kill(parentPID, 0) != 0 && errno == ESRCH {
            NSApp.terminate(nil)
            return
        }
        let source = DispatchSource.makeProcessSource(
            identifier: parentPID,
            eventMask: .exit,
            queue: .main
        )
        source.setEventHandler {
            NSApp.terminate(nil)
        }
        source.resume()
        parentExitSource = source
    }

    private func setupEditMenu() {
        let mainMenu = NSMenu()
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenuItem.submenu = appMenu

        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "Edit")
        editMenuItem.submenu = editMenu
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        NSApp.mainMenu = mainMenu
    }

    private func readAppIsRTL() -> Bool {
        guard let data = try? Data(contentsOf: storageFileURL),
              let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let state = parsed["state"] as? [String: Any],
              let rtl = state["isRTL"] as? Bool else {
            return false
        }
        return rtl
    }

    private func setupQuickNotePanel() {
        let initialRect = NSRect(x: 0, y: 0, width: panelWidth, height: minInputBarHeight)
        quickNotePanel = QuickNotePanel(
            contentRect: initialRect,
            styleMask: [.titled, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        quickNotePanel.level = .popUpMenu
        quickNotePanel.isFloatingPanel = true
        quickNotePanel.becomesKeyOnlyIfNeeded = false
        quickNotePanel.hidesOnDeactivate = false
        quickNotePanel.isReleasedWhenClosed = false
        quickNotePanel.isOpaque = false
        quickNotePanel.backgroundColor = .clear
        quickNotePanel.hasShadow = true
        quickNotePanel.acceptsMouseMovedEvents = true
        quickNotePanel.titleVisibility = .hidden
        quickNotePanel.titlebarAppearsTransparent = true
        quickNotePanel.standardWindowButton(.closeButton)?.isHidden = true
        quickNotePanel.standardWindowButton(.miniaturizeButton)?.isHidden = true
        quickNotePanel.standardWindowButton(.zoomButton)?.isHidden = true
        quickNotePanel.standardWindowButton(.closeButton)?.superview?.superview?.isHidden = true
        quickNotePanel.appearance = NSAppearance(named: .darkAqua)
        quickNotePanel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        quickNotePanel.delegate = self
        quickNotePanel.onEscape = { [weak self] in
            self?.closeQuickNotePanel(restorePreviousApp: true)
        }

        let card = FlippedCardView(frame: initialRect)
        card.wantsLayer = true
        card.appearance = NSAppearance(named: .darkAqua)
        card.layer?.backgroundColor = NSColor(calibratedRed: 0x16 / 255.0, green: 0x20 / 255.0, blue: 0x2b / 255.0, alpha: 0.98).cgColor
        card.layer?.cornerRadius = 12
        card.layer?.borderWidth = 1
        card.layer?.borderColor = NSColor.white.withAlphaComponent(0.18).cgColor
        cardView = card

        let dot = NSView(frame: NSRect(x: 14, y: 19, width: 8, height: 8))
        dot.wantsLayer = true
        dot.layer?.backgroundColor = NSColor(calibratedRed: 0.35, green: 0.67, blue: 1.0, alpha: 0.95).cgColor
        dot.layer?.cornerRadius = 4
        card.addSubview(dot)
        dotView = dot

        let enterHint = NSTextField(labelWithString: "↵")
        enterHint.font = NSFont.systemFont(ofSize: 12, weight: .semibold)
        enterHint.textColor = NSColor.white.withAlphaComponent(0.38)
        enterHint.alignment = .center
        card.addSubview(enterHint)
        enterHintField = enterHint

        let placeholder = NSTextField(labelWithString: "")
        placeholder.font = NSFont.systemFont(ofSize: 13.5, weight: .regular)
        placeholder.textColor = NSColor.white.withAlphaComponent(0.38)
        placeholder.backgroundColor = .clear
        placeholder.isBezeled = false
        placeholder.isEditable = false
        placeholder.isSelectable = false
        placeholder.lineBreakMode = .byTruncatingTail
        card.addSubview(placeholder)
        placeholderField = placeholder

        let textFrame = NSRect(x: 32, y: 11, width: panelWidth - 64, height: minInputBarHeight - 22)
        let scroll = NSScrollView(frame: textFrame)
        scroll.drawsBackground = false
        scroll.borderType = .noBorder
        scroll.hasVerticalScroller = false
        scroll.hasHorizontalScroller = false
        scroll.autohidesScrollers = true
        scroll.automaticallyAdjustsContentInsets = false
        scroll.contentInsets = NSEdgeInsets(top: 0, left: 0, bottom: 0, right: 0)
        scroll.scrollerInsets = NSEdgeInsets(top: 0, left: 0, bottom: 0, right: 0)

        let tv = QuickNoteTextView(frame: NSRect(origin: .zero, size: textFrame.size))
        tv.minSize = NSSize(width: 0, height: textFrame.height)
        tv.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        tv.isVerticallyResizable = true
        tv.isHorizontallyResizable = false
        tv.autoresizingMask = [.width]
        tv.isRichText = false
        tv.importsGraphics = false
        tv.allowsUndo = true
        tv.isAutomaticQuoteSubstitutionEnabled = false
        tv.isAutomaticDashSubstitutionEnabled = false
        tv.textContainerInset = NSSize(width: 0, height: 3)
        tv.textContainer?.widthTracksTextView = true
        tv.textContainer?.lineFragmentPadding = 4
        tv.delegate = self

        tv.onSubmit = { [weak self] in
            self?.submitQuickNote()
        }
        tv.onCancel = { [weak self] in
            self?.closeQuickNotePanel(restorePreviousApp: true)
        }
        tv.onTextChange = { [weak self] in
            self?.updateQuickNoteLayout()
        }

        scroll.documentView = tv
        card.addSubview(scroll)
        scrollView = scroll
        textView = tv

        let divider = NSView(frame: .zero)
        divider.wantsLayer = true
        divider.layer?.backgroundColor = NSColor.white.withAlphaComponent(0.09).cgColor
        divider.isHidden = true
        card.addSubview(divider)
        dividerView = divider

        let listContainer = FlippedCardView(frame: .zero)
        listContainer.isHidden = true
        card.addSubview(listContainer)
        sessionListContainer = listContainer

        quickNotePanel.contentView = card
    }

    private func applyDirectionAndPlaceholder() {
        isRTL = readAppIsRTL()
        textView.isRTLMode = isRTL
        textView.applyBrightTextStyling()

        if isRTL {
            placeholderField.stringValue = "یادداشت سریع... (Enter ثبت · Esc بستن)"
            placeholderField.alignment = .right
            placeholderField.baseWritingDirection = .rightToLeft
        } else {
            placeholderField.stringValue = "Quick note... (Enter to add · Esc to close)"
            placeholderField.alignment = .left
            placeholderField.baseWritingDirection = .leftToRight
        }
    }

    private func rebuildSessionRows(width: CGFloat) {
        sessionListContainer.subviews.forEach { $0.removeFromSuperview() }
        sessionRowViews.removeAll()

        let visibleNotes = Array(sessionSubmittedNotes.prefix(maxVisibleSessionRows))
        for (idx, item) in visibleNotes.enumerated() {
            let rowY = CGFloat(idx) * sessionRowHeight + 4
            let rowView = SessionNoteRowView(
                frame: NSRect(x: 4, y: rowY, width: width - 8, height: sessionRowHeight),
                item: item,
                isRTL: isRTL
            )
            rowView.onBeginSwipe = { [weak self] activeID in
                guard let self = self else { return }
                for r in self.sessionRowViews where r.item.id != activeID {
                    r.closeSwipeIfNeeded()
                }
            }
            rowView.onDelete = { [weak self] deletedItem in
                self?.deleteSessionNote(deletedItem)
            }
            sessionListContainer.addSubview(rowView)
            sessionRowViews.append(rowView)
        }
    }

    private func deleteSessionNote(_ item: SessionNoteItem) {
        sessionSubmittedNotes.removeAll { $0.id == item.id }
        sessionRowsDirty = true
        updateQuickNoteLayout()
        quickNotePanel.makeFirstResponder(textView)

        deleteTaskInStorageFile(item)
        DistributedNotificationCenter.default().postNotificationName(
            Notification.Name("com.alirezahaji.mytodo.deleteTask"),
            object: item.id,
            userInfo: ["id": item.id],
            deliverImmediately: true
        )
    }

    private func updateQuickNoteLayout() {
        let text = textView.string
        placeholderField.isHidden = !text.isEmpty

        scrollView.automaticallyAdjustsContentInsets = false
        scrollView.contentInsets = NSEdgeInsets(top: 0, left: 0, bottom: 0, right: 0)

        var neededTextHeight: CGFloat = 24
        var inputBarHeight = minInputBarHeight
        if let layoutManager = textView.layoutManager,
           let textContainer = textView.textContainer {
            layoutManager.ensureLayout(for: textContainer)
            let usedRect = layoutManager.usedRect(for: textContainer)
            neededTextHeight = max(24, ceil(usedRect.height + textView.textContainerInset.height * 2 + 2))
            inputBarHeight = min(maxInputBarHeight, max(minInputBarHeight, neededTextHeight + 22))
        }

        if isRTL {
            dotView.frame = NSRect(x: panelWidth - 22, y: 19, width: 8, height: 8)
            enterHintField.frame = NSRect(x: 12, y: 14, width: 16, height: 18)
        } else {
            dotView.frame = NSRect(x: 14, y: 19, width: 8, height: 8)
            enterHintField.frame = NSRect(x: panelWidth - 28, y: 14, width: 16, height: 18)
        }

        let textFrame = NSRect(x: 32, y: 11, width: panelWidth - 64, height: inputBarHeight - 22)
        scrollView.frame = textFrame
        textView.minSize = NSSize(width: textFrame.width, height: textFrame.height)
        if textView.frame.width != textFrame.width || textView.frame.height < textFrame.height {
            textView.frame = NSRect(x: 0, y: 0, width: textFrame.width, height: max(textFrame.height, neededTextHeight))
        }
        if neededTextHeight <= textFrame.height + 2 {
            scrollView.contentView.scroll(to: .zero)
            scrollView.reflectScrolledClipView(scrollView.contentView)
        }
        placeholderField.frame = NSRect(x: textFrame.minX + 4, y: 13, width: textFrame.width - 8, height: 20)

        let visibleCount = min(sessionSubmittedNotes.count, maxVisibleSessionRows)
        let listSectionHeight: CGFloat = visibleCount > 0
            ? (1 + CGFloat(visibleCount) * sessionRowHeight + 8)
            : 0

        if visibleCount > 0 {
            dividerView.isHidden = false
            dividerView.frame = NSRect(x: 12, y: inputBarHeight, width: panelWidth - 24, height: 1)
            sessionListContainer.isHidden = false
            sessionListContainer.frame = NSRect(
                x: 0,
                y: inputBarHeight + 1,
                width: panelWidth,
                height: listSectionHeight - 1
            )
            if sessionRowsDirty {
                sessionRowsDirty = false
                rebuildSessionRows(width: panelWidth)
            }
        } else {
            dividerView.isHidden = true
            sessionListContainer.isHidden = true
            if sessionRowsDirty {
                sessionRowsDirty = false
                sessionListContainer.subviews.forEach { $0.removeFromSuperview() }
                sessionRowViews.removeAll()
            }
        }

        let totalHeight = inputBarHeight + listSectionHeight
        let currentFrame = quickNotePanel.frame
        if abs(currentFrame.height - totalHeight) > 0.5 {
            var newOriginY = currentFrame.maxY - totalHeight
            if let screen = quickNotePanel.screen ?? NSScreen.main {
                let minY = screen.visibleFrame.minY + 12
                let maxY = screen.visibleFrame.maxY - totalHeight - 12
                newOriginY = max(minY, min(newOriginY, maxY))
            }
            let nextFrame = NSRect(
                x: currentFrame.origin.x,
                y: newOriginY,
                width: panelWidth,
                height: totalHeight
            )
            quickNotePanel.setFrame(nextFrame, display: true)
            cardView.frame = NSRect(origin: .zero, size: nextFrame.size)
        } else {
            cardView.frame = NSRect(origin: .zero, size: currentFrame.size)
        }
    }

    private func registerGlobalQuickNoteHotKey() {
        globalQuickNoteDelegate = self

        var eventType = EventTypeSpec(
            eventClass: OSType(kEventClassKeyboard),
            eventKind: UInt32(kEventHotKeyPressed)
        )

        let handler: EventHandlerUPP = { _, event, _ -> OSStatus in
            guard let event = event else { return OSStatus(eventNotHandledErr) }
            var hotKeyID = EventHotKeyID()
            let status = GetEventParameter(
                event,
                EventParamName(kEventParamDirectObject),
                EventParamType(typeEventHotKeyID),
                nil,
                MemoryLayout<EventHotKeyID>.size,
                nil,
                &hotKeyID
            )
            if status == noErr && hotKeyID.signature == OSType(0x4D54444F) && hotKeyID.id == 1 {
                DispatchQueue.main.async {
                    globalQuickNoteDelegate?.toggleQuickNotePanel()
                }
                return noErr
            }
            return OSStatus(eventNotHandledErr)
        }

        globalHotKeyHandlerUPP = handler
        let installStatus = InstallEventHandler(
            GetApplicationEventTarget(),
            handler,
            1,
            &eventType,
            nil,
            &eventHandlerRef
        )
        guard installStatus == noErr else { return }

        let hotKeyID = EventHotKeyID(signature: OSType(0x4D54444F), id: 1) // 'MTDO'
        _ = RegisterEventHotKey(
            UInt32(kVK_ANSI_N),
            UInt32(controlKey | optionKey),
            hotKeyID,
            GetApplicationEventTarget(),
            0,
            &hotKeyRef
        )
    }

    private func installPersistentMonitors() {
        localMouseMonitor = NSEvent.addLocalMonitorForEvents(
            matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown]
        ) { [weak self] event in
            guard let self = self, self.quickNotePanel.isVisible else { return event }
            if event.window !== self.quickNotePanel {
                self.closeQuickNotePanel(restorePreviousApp: false)
            }
            return event
        }

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAppDidResignActive),
            name: NSApplication.didResignActiveNotification,
            object: nil
        )
    }

    private func installGlobalMouseMonitor() {
        guard globalMouseMonitor == nil else { return }
        globalMouseMonitor = NSEvent.addGlobalMonitorForEvents(
            matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown]
        ) { [weak self] _ in
            guard let self = self, self.quickNotePanel.isVisible else { return }
            DispatchQueue.main.async {
                self.closeQuickNotePanel(restorePreviousApp: false)
            }
        }
    }

    private func removeGlobalMouseMonitor() {
        if let m = globalMouseMonitor {
            NSEvent.removeMonitor(m)
            globalMouseMonitor = nil
        }
    }

    @objc private func handleAppDidResignActive() {
        let elapsed = ProcessInfo.processInfo.systemUptime - lastToggleTimestamp
        if elapsed > 0.25 && quickNotePanel != nil && quickNotePanel.isVisible {
            closeQuickNotePanel(restorePreviousApp: false)
        }
    }

    func windowDidResignKey(_ notification: Notification) {
        let elapsed = ProcessInfo.processInfo.systemUptime - lastToggleTimestamp
        if elapsed > 0.25,
           let resignedWindow = notification.object as? NSWindow,
           resignedWindow === quickNotePanel,
           quickNotePanel.isVisible {
            closeQuickNotePanel(restorePreviousApp: false)
        }
    }

    @objc func toggleQuickNotePanel() {
        let now = ProcessInfo.processInfo.systemUptime
        guard now - lastToggleTimestamp > 0.12 else { return }
        lastToggleTimestamp = now

        if quickNotePanel.isVisible {
            closeQuickNotePanel(restorePreviousApp: true)
        } else {
            showQuickNotePanelAtCursor()
        }
    }

    private func showQuickNotePanelAtCursor() {
        if let frontApp = NSWorkspace.shared.frontmostApplication,
           frontApp.processIdentifier != ProcessInfo.processInfo.processIdentifier {
            previousFrontmostApp = frontApp
        }

        sessionSubmittedNotes.removeAll()
        sessionRowsDirty = true
        textView.string = ""
        applyDirectionAndPlaceholder()

        let mouse = NSEvent.mouseLocation
        let screen = NSScreen.screens.first(where: { NSMouseInRect(mouse, $0.frame, false) })
            ?? NSScreen.main
            ?? NSScreen.screens.first

        let panelSize = NSSize(width: panelWidth, height: minInputBarHeight)
        var originX = round(mouse.x - panelSize.width / 2)
        var originY = round(mouse.y - panelSize.height / 2)

        if let visible = screen?.visibleFrame {
            let margin: CGFloat = 12
            originX = max(visible.minX + margin, min(originX, visible.maxX - panelSize.width - margin))
            originY = max(visible.minY + margin, min(originY, visible.maxY - panelSize.height - margin))
        }

        let frame = NSRect(origin: NSPoint(x: originX, y: originY), size: panelSize)
        quickNotePanel.setFrame(frame, display: true)
        updateQuickNoteLayout()
        installGlobalMouseMonitor()

        NSApp.activate()
        quickNotePanel.makeKeyAndOrderFront(nil)
        textView.applyBrightTextStyling()
        quickNotePanel.makeFirstResponder(textView)

        DispatchQueue.main.async { [weak self] in
            guard let self = self, self.quickNotePanel.isVisible else { return }
            self.textView.applyBrightTextStyling()
            self.quickNotePanel.makeFirstResponder(self.textView)
        }
    }

    private func closeQuickNotePanel(restorePreviousApp: Bool) {
        guard quickNotePanel != nil && quickNotePanel.isVisible else { return }
        removeGlobalMouseMonitor()
        sessionSubmittedNotes.removeAll()
        sessionRowsDirty = true
        textView.string = ""
        quickNotePanel.orderOut(nil)

        if restorePreviousApp, let prev = previousFrontmostApp, !prev.isTerminated {
            prev.activate()
        }
        previousFrontmostApp = nil
    }

    private func submitQuickNote() {
        let trimmed = String(textView.string.trimmingCharacters(in: .whitespacesAndNewlines).prefix(10_000))
        guard !trimmed.isEmpty else {
            return
        }

        let newId = UUID().uuidString.lowercased()
        let item = SessionNoteItem(id: newId, text: trimmed)

        // Keep the note in the session list at the bottom of the popup
        sessionSubmittedNotes.insert(item, at: 0)
        sessionRowsDirty = true

        // Clear input for the next note without closing the popup
        textView.string = ""
        updateQuickNoteLayout()
        quickNotePanel.makeFirstResponder(textView)

        NSHapticFeedbackManager.defaultPerformer.perform(.generic, performanceTime: .now)

        // Safely prepend to disk backup and notify main myTodo app immediately
        prependTaskInStorageFile(item)
        DistributedNotificationCenter.default().postNotificationName(
            Notification.Name("com.alirezahaji.mytodo.prependTask"),
            object: trimmed,
            userInfo: ["id": newId, "text": trimmed],
            deliverImmediately: true
        )
    }

    private func prependTaskInStorageFile(_ item: SessionNoteItem) {
        let isoNow = ISO8601DateFormatter().string(from: Date())
        let newTask: [String: Any] = [
            "id": item.id,
            "content": item.text,
            "isSection": false,
            "isSubItem": false,
            "isNewlyCreated": false,
            "isDone": false,
            "completedAt": NSNull(),
            "createdAt": isoNow
        ]

        var root: [String: Any]
        if FileManager.default.fileExists(atPath: storageFileURL.path) {
            // NEVER wipe an existing file if reading or parsing fails
            guard let existingData = try? Data(contentsOf: storageFileURL),
                  var parsed = try? JSONSerialization.jsonObject(with: existingData) as? [String: Any],
                  var state = parsed["state"] as? [String: Any] else {
                return
            }
            var tasks = (state["tasks"] as? [[String: Any]]) ?? []
            if tasks.count == 1,
               let firstContent = tasks[0]["content"] as? String,
               firstContent.isEmpty,
               (tasks[0]["isSection"] as? Bool) != true,
               (tasks[0]["isDone"] as? Bool) != true {
                tasks = [newTask]
            } else {
                tasks.insert(newTask, at: 0)
            }
            state["tasks"] = tasks
            parsed["state"] = state
            root = parsed
        } else {
            root = ["state": ["tasks": [newTask]], "version": 0]
        }

        if let outData = try? JSONSerialization.data(withJSONObject: root) {
            try? outData.write(to: storageFileURL, options: .atomic)
            try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: storageFileURL.path)
        }
    }

    private func deleteTaskInStorageFile(_ item: SessionNoteItem) {
        guard let existingData = try? Data(contentsOf: storageFileURL),
              var parsed = try? JSONSerialization.jsonObject(with: existingData) as? [String: Any],
              var state = parsed["state"] as? [String: Any],
              var tasks = state["tasks"] as? [[String: Any]] else {
            return
        }

        let beforeCount = tasks.count
        tasks.removeAll { ($0["id"] as? String) == item.id }
        guard tasks.count != beforeCount else { return }

        if !tasks.contains(where: { ($0["isDone"] as? Bool) != true && ($0["isSection"] as? Bool) != true }) {
            let isoNow = ISO8601DateFormatter().string(from: Date())
            tasks.insert([
                "id": UUID().uuidString.lowercased(),
                "content": "",
                "isSection": false,
                "isSubItem": false,
                "isNewlyCreated": false,
                "isDone": false,
                "completedAt": NSNull(),
                "createdAt": isoNow
            ], at: 0)
        }

        state["tasks"] = tasks
        parsed["state"] = state

        if let outData = try? JSONSerialization.data(withJSONObject: parsed) {
            try? outData.write(to: storageFileURL, options: .atomic)
            try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: storageFileURL.path)
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = QuickNoteAppDelegate()
app.delegate = delegate
app.run()
