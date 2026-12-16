import WidgetKit
import SwiftUI

@main
struct WickCentralWidgetBundle: WidgetBundle {
    var body: some Widget {
        WickCentralLockScreenWidget()
        #if os(iOS)
        WickCentralLiveActivity()
        #endif
    }
}
