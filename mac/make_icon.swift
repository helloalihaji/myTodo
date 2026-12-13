import AppKit

let arguments = CommandLine.arguments
guard arguments.count == 2 else {
    fputs("Usage: swift make_icon.swift output.png\n", stderr)
    exit(2)
}

let size = NSSize(width: 1024, height: 1024)
let image = NSImage(size: size)
image.lockFocus()

let bounds = NSRect(origin: .zero, size: size)
let outer = NSBezierPath(roundedRect: bounds.insetBy(dx: 56, dy: 56), xRadius: 210, yRadius: 210)
let gradient = NSGradient(colors: [
    NSColor(calibratedRed: 0x1e / 255.0, green: 0x2b / 255.0, blue: 0x38 / 255.0, alpha: 1),
    NSColor(calibratedRed: 0x13 / 255.0, green: 0x1b / 255.0, blue: 0x24 / 255.0, alpha: 1)
])!
gradient.draw(in: outer, angle: -60)

NSColor.white.withAlphaComponent(0.12).setStroke()
outer.lineWidth = 8
outer.stroke()

let circleRect = NSRect(x: 252, y: 252, width: 520, height: 520)
let circlePath = NSBezierPath(ovalIn: circleRect)
NSColor(calibratedRed: 0.13, green: 0.77, blue: 0.37, alpha: 0.18).setFill()
circlePath.fill()

NSColor(calibratedRed: 0.29, green: 0.87, blue: 0.50, alpha: 1.0).setStroke()
circlePath.lineWidth = 44
circlePath.stroke()

let check = NSBezierPath()
check.move(to: NSPoint(x: 385, y: 505))
check.line(to: NSPoint(x: 475, y: 415))
check.line(to: NSPoint(x: 645, y: 600))
check.lineCapStyle = .round
check.lineJoinStyle = .round
check.lineWidth = 52
NSColor(calibratedRed: 0.29, green: 0.87, blue: 0.50, alpha: 1.0).setStroke()
check.stroke()

image.unlockFocus()

guard let tiff = image.tiffRepresentation,
      let bitmap = NSBitmapImageRep(data: tiff),
      let png = bitmap.representation(using: .png, properties: [:]) else {
    fputs("Could not create icon\n", stderr)
    exit(1)
}

try png.write(to: URL(fileURLWithPath: arguments[1]))
