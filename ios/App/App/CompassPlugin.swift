import Foundation
import CoreLocation
import Capacitor

/// Native compass for the live shooting direction. Uses CoreLocation heading, which needs no tap
/// (unlike the web DeviceOrientation permission on iOS) and reports True North when location is available,
/// matching the True North wind direction from the weather service. Heading stays on the phone.
@objc(CompassPlugin)
public class CompassPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "CompassPlugin"
    public let jsName = "Compass"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]

    private var manager: CLLocationManager?
    private var running = false

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard CLLocationManager.headingAvailable() else {
                call.resolve(["available": false])
                return
            }
            let locationManager: CLLocationManager
            if let existing = self.manager {
                locationManager = existing
            } else {
                locationManager = CLLocationManager()
                locationManager.delegate = self
                locationManager.headingFilter = 1
                self.manager = locationManager
            }
            if !self.running {
                locationManager.startUpdatingHeading()
                self.running = true
            }
            call.resolve(["available": true])
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.stopHeading()
            call.resolve()
        }
    }

    private func stopHeading() {
        if running {
            manager?.stopUpdatingHeading()
            running = false
        }
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateHeading newHeading: CLHeading) {
        // A negative accuracy means the heading is invalid.
        guard newHeading.headingAccuracy >= 0 else { return }
        let isTrueNorth = newHeading.trueHeading >= 0
        var heading = isTrueNorth ? newHeading.trueHeading : newHeading.magneticHeading
        heading = heading.truncatingRemainder(dividingBy: 360)
        if heading < 0 { heading += 360 }
        notifyListeners("heading", data: [
            "heading": heading,
            "trueNorth": isTrueNorth,
            "accuracy": newHeading.headingAccuracy
        ])
    }

    deinit {
        manager?.stopUpdatingHeading()
    }
}
