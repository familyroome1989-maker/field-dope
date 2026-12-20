import UIKit
import Capacitor

/// Capacitor bridge view controller that also registers the app's own native plugins (compass, printer).
public class FieldDOPEViewController: CAPBridgeViewController {
    override public func capacitorDidLoad() {
        bridge?.registerPluginInstance(CompassPlugin())
        bridge?.registerPluginInstance(PrinterPlugin())
    }
}

/// Opens the native iOS print sheet for a PDF built by the web app (Print / Save PDF buttons).
/// window.print() does nothing inside WKWebView, so the app sends a self-contained PDF here.
/// The iOS print sheet offers AirPrint and, from its share button, Save to Files as PDF.
@objc(PrinterPlugin)
public class PrinterPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PrinterPlugin"
    public let jsName = "Printer"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "printPdf", returnType: CAPPluginReturnPromise)
    ]

    @objc func printPdf(_ call: CAPPluginCall) {
        guard let base64 = call.getString("data"),
              let data = Data(base64Encoded: base64, options: .ignoreUnknownCharacters),
              !data.isEmpty else {
            call.reject("No PDF data")
            return
        }
        let jobName = call.getString("jobName") ?? "Field DOPE"
        DispatchQueue.main.async {
            guard UIPrintInteractionController.isPrintingAvailable else {
                call.reject("Printing is not available")
                return
            }
            guard let host = self.bridge?.viewController else {
                call.reject("No view controller")
                return
            }
            let controller = UIPrintInteractionController.shared
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .general
            info.jobName = jobName
            info.orientation = .portrait
            controller.printInfo = info
            controller.printingItem = data
            controller.showsNumberOfCopies = true

            let completion: UIPrintInteractionController.CompletionHandler = { _, _, error in
                if let error = error {
                    call.reject("Print failed: \(error.localizedDescription)")
                } else {
                    call.resolve(["presented": true])
                }
            }

            if UIDevice.current.userInterfaceIdiom == .pad {
                let view: UIView = host.view
                let rect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
                if !controller.present(from: rect, in: view, animated: true, completionHandler: completion) {
                    call.reject("Could not open the print sheet")
                }
            } else {
                if !controller.present(animated: true, completionHandler: completion) {
                    call.reject("Could not open the print sheet")
                }
            }
        }
    }
}
