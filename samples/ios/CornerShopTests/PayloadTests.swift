import XCTest
@testable import CornerShop

final class PayloadTests: XCTestCase {
    private let session = String(repeating: "ab", count: 16)

    func testPageviewHasNoEventNameOrReferrer() {
        let body = MiniNumbers.payload(type: "pageview", path: "shop", sessionId: session, eventName: "oops")
        XCTAssertEqual(body["type"] as? String, "pageview")
        XCTAssertEqual(body["path"] as? String, "/shop")
        XCTAssertEqual(body["sessionId"] as? String, session)
        XCTAssertNil(body["eventName"])
        XCTAssertNil(body["referrer"])
    }

    func testPropertiesIsAStringHoldingJson() {
        let body = MiniNumbers.payload(type: "custom", path: "/events", sessionId: session,
                                       eventName: "signup", properties: ["plan": "free", "source": "sample-app"])
        XCTAssertEqual(body["properties"] as? String, #"{"plan":"free","source":"sample-app"}"#)
    }

    func testEmptyPropertiesAreOmitted() {
        let body = MiniNumbers.payload(type: "custom", path: "/events", sessionId: session, eventName: "x")
        XCTAssertNil(body["properties"])
    }

    func testPathHasNoSpaces() {
        XCTAssertEqual(MiniNumbers.cleanPath("/my page"), "/my-page")
    }

    func testSessionIdIs32LowercaseHex() {
        let id = MiniNumbers.makeSessionId()
        XCTAssertEqual(id.count, 32)
        XCTAssertNotNil(id.range(of: "^[0-9a-f]{32}$", options: .regularExpression))
    }

    func testUserAgentNamesTheAppItsVersionAndTheDevice() {
        let os = OperatingSystemVersion(majorVersion: 26, minorVersion: 1, patchVersion: 0)
        XCTAssertEqual(MiniNumbers.userAgent(name: "CornerShop", version: "1.4", os: os, pad: false),
                       "CornerShop/1.4 (iPhone; CPU iPhone OS 26_1 like Mac OS X) Mobile")
        // An iPad leaves out "Mobile", so the dashboard counts it as a tablet; a space in the name is dropped
        XCTAssertEqual(MiniNumbers.userAgent(name: "Corner Shop", version: "1.4", os: os, pad: true),
                       "CornerShop/1.4 (iPad; CPU OS 26_1 like Mac OS X)")
    }
}
