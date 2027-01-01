import UIKit
import WebKit
import Capacitor

extension Notification.Name {
    static let wtwIncomingLink = Notification.Name("wtwIncomingLink")
}

/// A shared title link that opened the app (what-to-watch.kriskoivisto.com/t/movie/807). Held until the page is ready to take it.
enum IncomingLink {
    static var pending: String?
    static let host = "what-to-watch.kriskoivisto.com"

    static func receive(_ activity: NSUserActivity) {
        guard activity.activityType == NSUserActivityTypeBrowsingWeb, let url = activity.webpageURL, url.host == host else { return }
        // Only "/t/movie/123" or "/t/tv/123"; anything else just opens the app.
        guard url.path.range(of: #"^/t/(movie|tv)/[0-9]+$"#, options: .regularExpression) != nil else { return }
        pending = url.path
        NotificationCenter.default.post(name: .wtwIncomingLink, object: nil)
    }
}

/// The one screen of the app: a web view that shows the What Should I Watch? pages bundled inside the app.
class ShellViewController: CAPBridgeViewController {
    private var linkTries = 0

    /// Hand a waiting shared link to the page (window.wtwOpenLink, see public/app.js). The page may still be starting, so it
    /// tries again every half second for a while; the page answers true once it has opened the title.
    private func deliverLink() {
        guard let path = IncomingLink.pending, let web = webView, !web.isLoading, linkTries < 40 else { return }
        linkTries += 1
        web.evaluateJavaScript("window.wtwOpenLink ? window.wtwOpenLink('\(path)') : false") { [weak self] result, _ in
            if (result as? Bool) == true { IncomingLink.pending = nil; self?.linkTries = 0; return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self?.deliverLink() }
        }
    }

    override func capacitorDidLoad() {
        // Until the page loads: "Screen", the black of a TV that's off, same as the launch screen, so the page's
        // TV-on opening starts from black with no flash. Once it has loaded, "Paper" goes behind the page.
        webView?.isOpaque = false
        // The page asks for the list the website-version of the app kept (see LegacyStorage and public/lib/carryover.js).
        webView?.configuration.userContentController.addScriptMessageHandler(LegacyStorage(), contentWorld: .page, name: "wtwLegacy")
        // The list in iCloud, under the person's own Apple ID (see CloudStore and public/lib/cloud.js).
        webView?.configuration.userContentController.addScriptMessageHandler(CloudStore(), contentWorld: .page, name: "wtwCloud")
        NSUbiquitousKeyValueStore.default.synchronize()
        // No pinch and no zoom, ever. The page pins its own scale to 1; this makes the web view refuse it too, and puts
        // it back to 1 when the keyboard closes in case anything slipped through.
        if let scroll = webView?.scrollView {
            scroll.minimumZoomScale = 1
            scroll.maximumZoomScale = 1
            scroll.pinchGestureRecognizer?.isEnabled = false
        }
        NotificationCenter.default.addObserver(forName: UIResponder.keyboardWillHideNotification, object: nil, queue: .main) { [weak self] _ in
            self?.webView?.scrollView.setZoomScale(1, animated: false)
        }
        NotificationCenter.default.addObserver(forName: .wtwIncomingLink, object: nil, queue: .main) { [weak self] _ in
            self?.linkTries = 0
            self?.deliverLink()
        }
        setBackdrop(UIColor(named: "Screen") ?? .black)
        watchWindowControls()
    }

    private func setBackdrop(_ color: UIColor) {
        view.backgroundColor = color
        webView?.backgroundColor = color
        webView?.scrollView.backgroundColor = color
    }

    // iPad (iPadOS 26+): in a resized window the close / minimise / resize buttons sit on top of the page's top-left
    // corner, and no CSS safe-area value covers them. Measure how far they reach and hand it to the page as
    // --wc-l / --wc-t (0 on iPhone, on older iPads and in full screen); the page's header moves over by that much.
    private var wcLast = ""
    private var wcLoading: NSKeyValueObservation?

    private func watchWindowControls() {
        wcLoading = webView?.observe(\.isLoading, options: [.new]) { [weak self] _, change in
            if change.newValue == false {
                DispatchQueue.main.async {
                    self?.setBackdrop(UIColor(named: "Paper") ?? .systemBackground)
                    self?.pushWindowControls(force: true)
                    self?.deliverLink()
                }
            }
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

/// Reads the localStorage that the old version of the app (which opened the website) kept for
/// https://what-to-watch-kk.netlify.app, so the list can be copied into the bundled pages.
/// Read only: nothing is written to or deleted from the old storage. The page calls
/// webkit.messageHandlers.wtwLegacy.postMessage('read') and gets back JSON: {"ok":Bool,"data":{key:value}}.
///
/// A hidden web view on the same (default) data store loads the old origin as a top-level page, which is
/// how the old app saw it, so WebKit hands it the same storage. It tries the real page first, set up the
/// way the old app was (limited to app-bound domains), then the same without the network, then without the limit.
final class LegacyStorage: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    static let origin = "https://what-to-watch-kk.netlify.app"
    private static let js = "JSON.stringify(Object.fromEntries(Object.keys(localStorage).filter(function(k){return k.indexOf('wtw.')===0}).map(function(k){return [k,localStorage.getItem(k)]})))"

    private enum Way { case network(limited: Bool), html(limited: Bool) }
    private let ways: [Way] = [.network(limited: true), .html(limited: true), .network(limited: false), .html(limited: false)]

    private var live: [WKWebView] = []

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        var best: [String: String] = [:]
        var anySuccess = false
        func finish() {
            let ok = anySuccess
            let body: [String: Any] = ["ok": ok, "data": best]
            let json = (try? JSONSerialization.data(withJSONObject: body)).flatMap { String(data: $0, encoding: .utf8) } ?? "{\"ok\":false}"
            replyHandler(json, nil)
        }
        func next(_ i: Int) {
            if i >= ways.count { return finish() }
            attempt(ways[i]) { result in
                if let r = result {
                    anySuccess = true
                    if r.count > best.count { best = r }
                    if r["wtw.profile"] != nil { return finish() }   // got the list; no need to try the rest
                }
                next(i + 1)
            }
        }
        DispatchQueue.main.async { next(0) }
    }

    private var handlers: [ObjectIdentifier: (WKWebView, (([String: String]?) -> Void))] = [:]

    private func attempt(_ way: Way, _ done: @escaping ([String: String]?) -> Void) {
        let config = WKWebViewConfiguration()   // default data store: the same one the old app's web view used
        let limited: Bool
        switch way { case .network(let l), .html(let l): limited = l }
        config.limitsNavigationsToAppBoundDomains = limited
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        live.append(web)
        var finished = false
        let end: ([String: String]?) -> Void = { [weak self, weak web] r in
            if finished { return }
            finished = true
            if let web = web { self?.handlers[ObjectIdentifier(web)] = nil; self?.live.removeAll { $0 === web } }
            done(r)
        }
        handlers[ObjectIdentifier(web)] = (web, { r in end(r) })
        switch way {
        case .network: web.load(URLRequest(url: URL(string: LegacyStorage.origin + "/icon.svg")!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 6))
        case .html: web.loadHTMLString("<!doctype html><title>.</title>", baseURL: URL(string: LegacyStorage.origin + "/"))
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { end(nil) }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let h = handlers[ObjectIdentifier(webView)]?.1 else { return }
        webView.evaluateJavaScript(LegacyStorage.js) { value, _ in
            guard let text = value as? String, let data = text.data(using: .utf8),
                  let obj = try? JSONSerialization.jsonObject(with: data) as? [String: String] else { return h(nil) }
            h(obj)
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { handlers[ObjectIdentifier(webView)]?.1(nil) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { handlers[ObjectIdentifier(webView)]?.1(nil) }
}

/// The list in iCloud key-value storage: it follows the Apple ID the phone or iPad is signed in with, so a new
/// phone, a reinstall or an iPad gets it back with no account to make. Not signed in to iCloud: it stays local.
/// The page calls webkit.messageHandlers.wtwCloud.postMessage({op:'get'}) and gets back the saved string (or nil),
/// or postMessage({op:'set', value:String}) to save it.
final class CloudStore: NSObject, WKScriptMessageHandlerWithReply {
    static let key = "profile"
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let kv = NSUbiquitousKeyValueStore.default
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else { replyHandler(nil, "bad message"); return }
        switch op {
        case "get":
            kv.synchronize()
            replyHandler(kv.string(forKey: CloudStore.key), nil)
        case "set":
            guard let value = body["value"] as? String else { replyHandler(nil, "no value"); return }
            kv.set(value, forKey: CloudStore.key)
            replyHandler(kv.synchronize(), nil)
        default:
            replyHandler(nil, "unknown op")
        }
    }
}
