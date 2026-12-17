import Capacitor

/// Capacitor bridge view controller that also registers the app's own native compass plugin.
public class FieldDOPEViewController: CAPBridgeViewController {
    override public func capacitorDidLoad() {
        bridge?.registerPluginInstance(CompassPlugin())
    }
}
