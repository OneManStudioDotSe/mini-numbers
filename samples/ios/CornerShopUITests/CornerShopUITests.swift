import XCTest

/// Walks the whole flow against a real Mini Numbers server. Pass the key with `-projectKey` (here a launch
/// argument; set the PROJECT_KEY environment variable of the test run to override the default).
final class CornerShopUITests: XCTestCase {
    func testWalkThrough() {
        let app = XCUIApplication()
        let env = ProcessInfo.processInfo.environment
        let key = env["PROJECT_KEY"] ?? ""
        let server = env["SERVER_URL"] ?? "http://localhost:8092"
        app.launchArguments = ["-serverUrl", server, "-projectKey", key]
        app.launch()

        // Shop -> Mug -> Buy -> Refund -> back
        app.buttons["product-mug"].tap()
        app.buttons["Buy"].tap()
        XCTAssertTrue(app.staticTexts["Sent purchase · €12.00"].waitForExistence(timeout: 2))
        app.buttons["Refund"].tap()
        XCTAssertTrue(app.staticTexts["Sent refund · -€12.00"].waitForExistence(timeout: 2))
        app.buttons["back"].tap()
        XCTAssertTrue(app.buttons["product-notebook"].waitForExistence(timeout: 2))

        // Events -> Sign up -> Open the docs
        app.buttons["tab-events"].tap()
        app.buttons["Sign up"].tap()
        XCTAssertTrue(app.staticTexts["signup"].waitForExistence(timeout: 2))
        app.buttons["Open the docs"].tap()
        sleep(2)
        app.activate()

        // Settings -> Don't track me -> move around: everything must say "not sent"
        app.buttons["tab-settings"].tap()
        // Optional: stay here long enough for a heartbeat (HEARTBEAT_WAIT seconds, e.g. 35).
        if let wait = env["HEARTBEAT_WAIT"].flatMap(UInt32.init) { sleep(wait) }
        let toggle = app.switches.firstMatch
        XCTAssertTrue(toggle.waitForExistence(timeout: 2))
        toggle.tap()
        app.buttons["tab-shop"].tap()
        app.buttons["product-mug"].tap()
        app.buttons["Buy"].tap()
        // Tapping the Shop tab while a product is open goes back to the list.
        app.buttons["tab-shop"].tap()
        XCTAssertTrue(app.buttons["product-notebook"].waitForExistence(timeout: 2))
        app.buttons["tab-events"].tap()
        XCTAssertTrue(app.staticTexts["not sent"].firstMatch.waitForExistence(timeout: 2))

        // Leave the app the way it started.
        app.buttons["tab-settings"].tap()
        app.switches.firstMatch.tap()
    }
}
