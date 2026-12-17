import Capacitor

/// Capacitor bridge view controller that also registers the app's own native compass plugin.
class FieldDOPEViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(CompassPlugin())
    }
}
