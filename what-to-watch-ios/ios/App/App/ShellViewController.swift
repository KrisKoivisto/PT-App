import UIKit
import WebKit
import Capacitor

/// The one screen of the app: a web view that opens What to Watch.
class ShellViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        // Behind the page: "Paper" from the asset catalog, the same color as the launch screen (light and dark).
        let paper = UIColor(named: "Paper") ?? .systemBackground
        view.backgroundColor = paper
        webView?.isOpaque = false
        webView?.backgroundColor = paper
        webView?.scrollView.backgroundColor = paper
        watchWindowControls()
    }

    // iPad (iPadOS 26+): in a resized window the close / minimise / resize buttons sit on top of the page's top-left
    // corner, and no CSS safe-area value covers them. Measure how far they reach and hand it to the page as
    // --wc-l / --wc-t (0 on iPhone, on older iPads and in full screen); the page's header moves over by that much.
    private var wcLast = ""
    private var wcLoading: NSKeyValueObservation?

    private func watchWindowControls() {
        wcLoading = webView?.observe(\.isLoading, options: [.new]) { [weak self] _, change in
            if change.newValue == false { DispatchQueue.main.async { self?.pushWindowControls(force: true) } }
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        pushWindowControls(force: false)
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        pushWindowControls(force: false)
    }

    private func pushWindowControls(force: Bool) {
        var left: CGFloat = 0, top: CGFloat = 0
        if #available(iOS 26.0, *), UIDevice.current.userInterfaceIdiom == .pad {
            let plain = view.safeAreaInsets
            left = view.edgeInsets(for: .safeArea(cornerAdaptation: .horizontal)).left - plain.left
            top = view.edgeInsets(for: .safeArea(cornerAdaptation: .vertical)).top - plain.top
            if left < 12 { left = 0 }   // full screen reports a few points for the rounded corner, not buttons
            if top < 1 { top = 0 }
        }
        let js = "document.documentElement.style.setProperty('--wc-l','\(Int(left.rounded()))px');"
               + "document.documentElement.style.setProperty('--wc-t','\(Int(top.rounded()))px');"
        if !force && js == wcLast { return }
        guard let web = webView, web.url != nil, !web.isLoading else { return }
        wcLast = js
        web.evaluateJavaScript(js, completionHandler: nil)
    }
}
