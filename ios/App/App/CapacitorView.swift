import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> FieldDOPEViewController {
        FieldDOPEViewController()
    }

    public func updateUIViewController(_ vc: FieldDOPEViewController, context: Context) {}
}
