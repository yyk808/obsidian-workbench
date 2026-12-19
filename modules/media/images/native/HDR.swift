// Desktop publication encoder. Only image bytes pass through stdin/stdout.
// Core Image expands gain maps (or PQ/HLG) and writes an ISO 21496-1 JPEG.
import CoreImage
import Foundation
import ImageIO

func fail(_ reason: String) -> Never {
    FileHandle.standardError.write(Data(reason.utf8))
    exit(1)
}

let data = FileHandle.standardInput.readDataToEndOfFile()
let args = CommandLine.arguments
let output = FileHandle.standardOutput
guard let hdr = CIImage(data: data, options: [.expandToHDR: true, .applyOrientationProperty: true]),
      hdr.contentHeadroom > 1, hdr.extent.width > 0, hdr.extent.height > 0 else {
    fail("无法解码 HDR 高光")
}
if args.count == 2 && args[1] == "size" {
    output.write(Data("\(Int(hdr.extent.width)) \(Int(hdr.extent.height))".utf8))
    exit(0)
}
guard args.count == 4, let width = Int(args[1]), let height = Int(args[2]),
      width > 0, height > 0, width <= 65535, height <= 65535, width * height <= 40_000_000,
      let quality = Double(args[3]), (0...1).contains(quality),
      let sdr = CIImage(data: data, options: [.toneMapHDRtoSDR: true, .applyOrientationProperty: true]),
      hdr.extent == sdr.extent, let space = CGColorSpace(name: CGColorSpace.displayP3)
else { fail("无效的输出尺寸、质量或底图") }

// Apply identical orientation, scale and center crop to the two renditions.
// The plugin has already resolved the preset's sizing and enlargement rules.
let bounds = CGRect(x: 0, y: 0, width: width, height: height)
let factor = max(bounds.width / hdr.extent.width, bounds.height / hdr.extent.height)
func scaled(_ image: CIImage) -> CIImage {
    let resized = image.clampedToExtent().transformed(by: CGAffineTransform(scaleX: factor, y: factor),
                                                      highQualityDownsample: true)
    let dx = bounds.midX - image.extent.midX * factor
    let dy = bounds.midY - image.extent.midY * factor
    return resized.transformed(by: CGAffineTransform(translationX: dx, y: dy))
        .cropped(to: bounds).settingProperties([:])
}
let context = CIContext()
let compression = CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String)
guard let jpeg = context.jpegRepresentation(of: scaled(sdr), colorSpace: space,
        options: [.hdrImage: scaled(hdr), compression: quality]),
      let decoded = CIImage(data: jpeg, options: [.expandToHDR: true]),
      decoded.contentHeadroom > 1, decoded.extent == bounds,
      let map = CIImage(data: jpeg, options: [.auxiliaryHDRGainMap: true]),
      context.createCGImage(map, from: map.extent, format: .RGBA8, colorSpace: space, deferred: false) != nil,
      context.createCGImage(decoded, from: bounds, format: .RGBAh,
                            colorSpace: CGColorSpace(name: CGColorSpace.extendedLinearDisplayP3), deferred: false) != nil
else { fail("压缩后的 HDR JPEG 未通过解码校验") }
output.write(jpeg)
