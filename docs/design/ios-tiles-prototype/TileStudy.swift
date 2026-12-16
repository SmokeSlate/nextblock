// Prototype only. Compare eight iOS Tile layouts at tilestudy://1 through tilestudy://8.
import SwiftUI

func hex(_ value:Int)->Color {
    Color(red:Double(value>>16)/255, green:Double(value>>8 & 255)/255, blue:Double(value & 255)/255)
}
let pine=hex(0x173d35), blue=hex(0xbad4ff), lime=hex(0xd3f597), peach=hex(0xffd6b3)
let lilac=hex(0xe5d6ff), butter=hex(0xf7e6b1), aqua=hex(0xb8e6df), rose=hex(0xf4c6c8), mist=hex(0xe5ebe5)
let hours=["7:45","8:10","9:20","10:30","11:05","12:05","1:40"]
let ends=["8:00","9:10","10:20","10:55","11:55","1:30","2:40"]
let course=["Assembly","Hon Biology","English IX","Flex","Spanish II","Lunch","Geometry"]
let detail=["Main Auditorium","B-S010","B-50","Student Center","A-131","Both schools","B-L208"]
let letters=["person.3.fill","G","A","clock","B","fork.knife","D"]
let colors=[mist,aqua,butter,rose,blue,peach,lilac]
let tasks=["Practice vocabulary","Unit 5 review","Geometry proofs"]
let subjects=["Spanish II","Hon Biology","Geometry"]
let times=["2:30 PM","4:00 PM","Tomorrow"]
let tabTitles=["Today","Work","Classes","Lunch"]
let tabIcons=["calendar","checklist","book.closed.fill","fork.knife"]
func nbFont(_ size:CGFloat,_ weight:Font.Weight = .regular)->Font { .system(size:size,weight:weight) }
func symbol(_ name:String,_ size:CGFloat=18)->some View {
    Image(systemName:name).font(.system(size:size,weight:.semibold))
}
func tileTag(_ str:String)->some View {
    Text(str.uppercased()).font(nbFont(12,.bold)).tracking(1.25)
}
func heading(_ name:String,_ size:CGFloat = 36)->some View {
    Text(name).font(.system(size:size,weight:.semibold,design:.serif)).tracking(-size*0.04).lineLimit(1).minimumScaleFactor(0.7)
}
func tileBadge(_ i:Int,_ size:CGFloat=28)->some View {
    Group {
        if letters[i].count == 1 {Text(letters[i]).font(nbFont(size*0.57,.bold))}
        else {symbol(letters[i],size*0.48)}
    }.frame(width:size,height:size).background(.white.opacity(0.68),in:.rect(cornerRadius:size*0.33)).foregroundStyle(pine)
}
func line(_ label:String, _ right:String = "")->some View {
    HStack{Text(label).font(nbFont(21,.bold)).tracking(-0.65);Spacer()
        if !right.isEmpty {Text(right).font(nbFont(14,.medium)).foregroundStyle(.secondary)}
        symbol("chevron.right",12).opacity(0.6)
    }.padding(.horizontal,3)
}
extension View {
    func panel(_ fill:Color,_ radius:CGFloat=24)->some View {
        self.foregroundStyle(pine).background(fill,in:RoundedRectangle(cornerRadius:radius,style:.continuous))
    }
    func expand()->some View {frame(maxWidth:.infinity,alignment:.leading)}
    func card(_ h:CGFloat, _ fill:Color, _ r:CGFloat=24, pad:CGFloat=16)->some View {
        self.padding(pad).frame(maxWidth:.infinity,minHeight:h,maxHeight:h,alignment:.topLeading).panel(fill,r)
    }
}
struct Flower:View {
    var phase:Double = 0
    var body:some View {
        Canvas { c,s in
            c.translateBy(x:s.width/2,y:s.height/2)
            for _ in 0..<16 {
                c.rotate(by:.degrees(180/16))
                let w = s.width
                c.stroke(Path(ellipseIn:CGRect(x:-w*0.49,y:-w*0.16,width:w*0.98,height:w*0.32)),with:.color(pine.opacity(0.85)),lineWidth:max(0.95,w/140))
            }
        }.aspectRatio(1,contentMode:.fit).rotationEffect(.degrees(phase))
    }
}
struct ProgressLine:View {
    var fraction:CGFloat = 0.4
    var body:some View {
        GeometryReader { proxy in
            Capsule().fill(pine.opacity(0.16)).overlay(alignment:.leading) {
                Capsule().fill(pine).frame(width:proxy.size.width*fraction)
            }
        }.frame(height:5)
    }
}
struct Surface: View {
    @Environment(\.colorScheme) var scheme
    @State var tab = 0
    @State var selected = 4
    @State var sheet:String?
    @State var complete:Set<Int> = []
    let id:Int
    var dark:Bool { scheme == .dark }
    var paper:Color { id==8 ? (dark ? hex(0x1b2c25) : hex(0xeaf0e4)) : (dark ? hex(0x14221f) : hex(0xf7f7f1)) }
    var sky:Color {dark ? hex(0x203755):blue}
    var ink:Color { dark ? hex(0xf4f6ed) : pine }
    var base:Color { dark ? hex(0x263732) : .white }
    var body:some View {
        TabView(selection:$tab) {
            Tab("Today",systemImage:"calendar",value:0) { today }
            Tab("Work",systemImage:"checklist",value:1) { other(1) }
            Tab("Classes",systemImage:"book.closed.fill",value:2) { other(2) }
            Tab("Lunch",systemImage:"fork.knife",value:3) { other(3) }
        }
        .tabBarMinimizeBehavior(.onScrollDown)
        .tint(dark ? lime : pine)
        .sheet(isPresented:Binding(get:{sheet != nil},set:{if !$0 {sheet=nil}})) {
            VStack(alignment:.leading,spacing:18) {
                heading(sheet ?? "")
                if let i = course.firstIndex(of:sheet ?? "") {
                    Text("\(hours[i]) – \(ends[i])   ·   \(detail[i])").font(.title3)
                    if i==5 { mealRows }
                    else {Text("Block \(letters[i].count == 1 ? letters[i] : "•")   ·   Monday, December 14").foregroundStyle(.secondary)}
                } else if sheet == "December" { dates }
                else if sheet == "New task" { TextField("Task name",text:.constant("")).textFieldStyle(.roundedBorder); Label("Due today",systemImage:"calendar") }
                else {Label("Appearance",systemImage:"paintpalette"); Label("Connections",systemImage:"link");Label("Widgets",systemImage:"square.grid.2x2") }
            }.expand().padding(26).presentationDetents([.height(260)]).presentationDragIndicator(.visible)
        }
    }
    func other(_ n:Int)->some View {
        ScrollView {
            VStack(alignment:.leading,spacing:14){
                heading(tabTitles[n])
                if n==1 { workRows(3) }
                if n==2 { ForEach([1,2,4,6],id:\.self){ i in lesson(i) } }
                if n==3 { mealRows.card(100,peach) }
            }.padding()
        }.background(paper).foregroundStyle(ink)
    }
    var today:some View {
        ScrollView {
            VStack(spacing:0) {
                switch id {
                case 1: mosaic
                case 2: bell
                case 3: focus
                case 4: week
                case 5: work
                case 6: campus
                case 7: dial
                default: deck
                }
            }.padding(.bottom,22)
        }.scrollIndicators(.hidden)
        .background {
            paper.ignoresSafeArea()
            if id==3 || id==6 {
                VStack(spacing:0) {
                    (id==6 ? hex(0x19483e) : sky)
                        .frame(height:id==3 ? 350 : 190)
                    Spacer()
                }.ignoresSafeArea()
            }
        }.foregroundStyle(ink)
    }
    func glassButton(_ sf:String, _ action:@escaping ()->Void)->some View {
        Button(action:action){symbol(sf,19).frame(width:44,height:44)}
            .buttonStyle(.plain).glassEffect(.regular.interactive(),in:.circle)
    }
    var tools:some View {
        GlassEffectContainer(spacing:12) {
            HStack(spacing:0){
                Button{sheet="New task"} label:{symbol("plus",21).frame(width:45,height:44)}
                Button{sheet="Settings"} label:{symbol("person.crop.circle",23).frame(width:45,height:44)}
            }.buttonStyle(.plain).glassEffect(.regular.interactive())
        }
    }
    func top(_ title:String="Today", subtitle:String="Monday, December 14",profile:Bool=false)->some View {
        HStack(spacing:8){
            VStack(alignment:.leading,spacing:0){
                if !subtitle.isEmpty {Text(subtitle).font(nbFont(15,.medium)).foregroundStyle(.secondary)}
                heading(title,36)
            }
            Spacer()
            if profile {glassButton("person.crop.circle"){sheet="Settings"}}
            else { tools }
        }.frame(height:subtitle.isEmpty ? 48 : 62)
    }
    var dates:some View {
        HStack(spacing:3){
            ForEach(0..<7){i in
                VStack(spacing:4) {
                    Text(["S","M","T","W","T","F","S"][i]).font(nbFont(12,.medium)).opacity(0.72)
                    Text("\(13+i)").font(nbFont(18,.semibold))
                }.frame(maxWidth:.infinity,minHeight:54).foregroundStyle(i==1 ? paper : ink)
                    .background(i==1 ? ink : Color.clear,in:.capsule)
            }
        }.onTapGesture{sheet="December"}
    }
    func lesson(_ i:Int, height:CGFloat = 62)->some View {
        HStack(spacing:11){
            tileBadge(i,32)
            Text(course[i]).font(nbFont(18,.semibold)).tracking(-0.45)
            Spacer()
            Text("\(hours[i]) – \(ends[i])").font(nbFont(14,.medium))
        }.padding(.horizontal,14).frame(height:height).panel(colors[i],19).onTapGesture{sheet=course[i]}
    }
    func small(_ i:Int,_ h:CGFloat=76)->some View {
        VStack(alignment:.leading,spacing:6) {
            HStack{tileBadge(i,24);Spacer();Text(hours[i]+" – "+ends[i]).font(nbFont(13,.medium))}
            Text(course[i]).font(nbFont(17,.semibold)).tracking(-0.5)
        }.card(h,colors[i],19,pad:12).onTapGesture{sheet=course[i]}
    }
    var mealRows:some View {
        VStack(spacing:6){
            HStack{Text("North").bold();Spacer();Text("Crispy chicken")}
            HStack{Text("South Campus").bold();Spacer();Text("Coconut curry")}
        }.font(nbFont(15)).tracking(-0.26).lineLimit(1).minimumScaleFactor(0.8)
    }
    func workRows(_ n:Int)->some View {
        VStack(spacing:0){
            ForEach(0..<n,id:\.self){i in
                Button {withAnimation{if complete.contains(i){complete.remove(i)}else{complete.insert(i)}}} label:{
                    HStack(spacing:12) {
                        symbol(complete.contains(i) ? "checkmark.circle.fill" : "circle",22).opacity(0.6)
                        VStack(alignment:.leading,spacing:4) {
                            Text(tasks[i]).font(nbFont(17,.semibold)).tracking(-0.4).strikethrough(complete.contains(i))
                            HStack(spacing:6){Circle().fill([blue,aqua,lilac][i]).frame(width:9,height:9);Text(subjects[i]).font(nbFont(14)).opacity(0.7)}
                        }
                        Spacer()
                        Text(times[i]).font(nbFont(14,.medium)).foregroundStyle(.secondary)
                    }.frame(height:id==4 ? 51:66).contentShape(Rectangle())
                }.buttonStyle(.plain)
                if i<n-1 { Divider().padding(.leading,34) }
            }
        }.padding(.horizontal,16).background(base,in:.rect(cornerRadius:22))
    }
    var briefTomorrow:some View {
        HStack(spacing:6) {
            Text("Tomorrow").font(nbFont(16,.semibold));Spacer(minLength:2)
            ForEach([0,6,1,3,2,5,4],id:\.self){i in
                Group{ if letters[i].count==1 {Text(letters[i]).font(nbFont(14,.bold))} else {symbol(letters[i],13)} }
                .frame(width:28,height:31).panel(colors[i],9)
            }
            symbol("chevron.right",11).opacity(0.6)
        }.padding(.horizontal,14).frame(height:55).background(base,in:.rect(cornerRadius:20))
    }
    var tomorrow:some View {
        VStack(spacing:11){
            HStack{Text("Tomorrow").bold();Text("Tue, Dec 15").opacity(0.65);Spacer();Text("7:45 – 2:40");symbol("chevron.right",11)}.font(nbFont(15))
            HStack(spacing:5){
                ForEach([0,6,1,3,2,5,4],id:\.self){i in
                    Group{ if letters[i].count==1 {Text(letters[i]).bold()} else {symbol(letters[i],15)} }
                    .frame(maxWidth:.infinity,minHeight:37).panel(colors[i],12)
                }
            }
        }.padding(14).background(base,in:.rect(cornerRadius:22)).onTapGesture{sheet="December"}
    }
    func hero(_ h:CGFloat=164)->some View {
        HStack(spacing:0){
            VStack(alignment:.leading,spacing:6) {
                HStack(spacing:7){Circle().frame(width:7,height:7);tileTag("Now  ·  B block")}
                Spacer()
                Text("Spanish II").font(nbFont(36,.bold)).tracking(-1.55)
                Text("A-131  ·  11:05 – 11:55").font(nbFont(16,.medium))
                Spacer()
                HStack(spacing:10){ProgressLine().frame(width:98); Text("30 min left").font(nbFont(14,.semibold))}
            }
            Spacer(minLength:2)
            Flower().frame(width:121)
        }.card(h,blue,29,pad:16).onTapGesture{ sheet=course[4] }
    }


    // 1. Keep the hero and the six other periods in a single viewport.
    var mosaic:some View {
        VStack(spacing:10) {
            top("Mon, Dec 14",subtitle:"")
            dates.padding(.bottom,2)
            hero()
            HStack(spacing:10) { small(0); small(1) }
            HStack(spacing:10) { small(2); small(3) }
            HStack(spacing:10) { small(5); small(6) }
            HStack(spacing:10) {
                VStack(alignment:.leading,spacing:4) {
                    HStack {tileTag("Due today");Spacer();symbol("checklist",18)}
                    Spacer()
                    Text("2 tasks").font(nbFont(26,.bold)).tracking(-1)
                    Text("35 min of work").font(nbFont(15))
                }.card(116,lime,22).onTapGesture{tab=1}
                VStack(alignment:.leading,spacing:4) {
                    HStack{tileTag("Lunch");Spacer();symbol("fork.knife",17)}
                    Spacer()
                    Text("Crispy chicken").bold()
                    Text("Coconut curry")
                }.font(nbFont(16)).card(116,peach,22).onTapGesture{tab=3}
            }
            tomorrow
            workRows(2)
        }.padding(.horizontal,16).padding(.top,7)
    }
    // 2. Read down a time axis with current progress and room numbers.
    var bell:some View {
        VStack(spacing:12){
            HStack {
                heading("Monday",34)
                Spacer()
                Button{sheet="December"} label:{
                    HStack{Text("Dec 14").font(nbFont(17,.semibold));symbol("chevron.down",12)}.padding(.horizontal,16).frame(height:44)
                }.buttonStyle(.plain).glassEffect(.regular.interactive())
                glassButton("plus"){sheet="New task"}
            }.frame(height:55)
            VStack(spacing:7) {
                ForEach(0..<7){ i in
                    HStack(alignment:.top,spacing:11) {
                        Text(hours[i]).font(nbFont(15,i==4 ? .bold : .medium)).monospacedDigit()
                            .opacity(i<4 ? 0.65:1).frame(width:46,alignment:.trailing).padding(.top,16)
                        ZStack(alignment:.top) {
                            Rectangle().fill(ink.opacity(0.17)).frame(width:1.5).padding(.vertical,-4)
                            Circle().fill(i==4 ? ink:colors[i]).frame(width:11,height:11)
                                .overlay{Circle().stroke(paper,lineWidth:3)}.padding(.top,20)
                        }.frame(width:12)
                        VStack(alignment:.leading,spacing:9) {
                            HStack(spacing:10) {
                                tileBadge(i,27)
                                Text(course[i]).font(nbFont(i==4 ? 25:18,.semibold)).tracking(-0.5)
                                Spacer(minLength:2)
                                if i==4 { Text("Now").font(nbFont(13,.bold)).padding(.horizontal,11).padding(.vertical,5).foregroundStyle(blue).background(pine,in:.capsule) }
                                else if i != 5 { Text([0,3].contains(i) ? ends[i]:detail[i]).font(nbFont(14,.medium)).opacity(0.72) }
                                else {Text("Until 1:30").font(nbFont(14))}
                            }
                            if i==4 {
                                HStack {Text("A-131  ·  Ends 11:55");Spacer();Text("30m left").bold()}.font(nbFont(15))
                                ProgressLine()
                            }
                            if i==5 {mealRows}
                        }.card(i==4 ? 114 : i==5 ? 110 : 57,colors[i],20,pad:14)
                        .onTapGesture{sheet=course[i]}
                    }.frame(height:i==4 ? 114 : i==5 ? 110 : 57)
                }
            }
            tomorrow
            HStack {symbol("checkmark.circle",18);Text("2 due today").bold();Spacer();Text("35 min");symbol("chevron.right",12)}.padding(.horizontal,16).frame(height:44).panel(lime,20).onTapGesture{tab=1}
            workRows(2)
        }.padding(.horizontal,16).padding(.top,8)
    }
    // 3. A full-bleed live class with a compact, reachable afternoon.
    var focus:some View {
        VStack(spacing:0) {
            VStack(alignment:.leading,spacing:13) {
                HStack {
                    glassButton("calendar"){sheet="December"}
                    Text("Mon, Dec 14").font(nbFont(17,.semibold))
                    Spacer()
                    tools
                }
                HStack(alignment:.center,spacing:4){
                    VStack(alignment:.leading,spacing:8){
                        tileTag("B block   /   Now")
                        heading("Spanish II",42)
                        Label("A-131",systemImage:"mappin.and.ellipse").font(nbFont(19,.medium))
                    }
                    Spacer(minLength:0)
                    ZStack {
                        Circle().stroke(ink.opacity(0.15),lineWidth:9)
                        Circle().trim(from:0,to:0.60).stroke(ink,style:StrokeStyle(lineWidth:9,lineCap:.round)).rotationEffect(.degrees(-90))
                        VStack(spacing:-3){Text("30").font(nbFont(55,.semibold)).tracking(-3);Text("min left").font(nbFont(15,.medium))}
                    }.frame(width:120,height:120).padding(5)
                }.onTapGesture{sheet=course[4]}
                HStack{symbol("clock",16);Text("11:05 – 11:55");Spacer();Text("20 min elapsed")}.font(nbFont(16,.medium))
            }.padding(.horizontal,21).padding(.top,8).padding(.bottom,38).foregroundStyle(ink).background(sky)
            VStack(spacing:10) {
                Capsule().fill(ink.opacity(0.2)).frame(width:40,height:5)
                line("Up next","2 blocks")
                VStack(alignment:.leading,spacing:13) {
                    HStack{symbol("fork.knife");Text("Lunch").font(nbFont(21,.bold));Spacer();Text("12:05 – 1:30").font(nbFont(16,.medium))}
                    mealRows
                }.card(111,peach).onTapGesture{tab=3}
                lesson(6,height:61)
                line("Due today","35 min")
                workRows(2)
                tomorrow
                line("Earlier today","4 blocks").padding(.top,15)
                ForEach(0..<4){i in lesson(i)}
            }.padding(.horizontal,16).padding(.top,11)
                .background(paper,in:.rect(cornerRadius:33)).padding(.top,-22)
        }
    }
    // 4. A week of compact tiles, with names for the selected block below.
    var week:some View {
        let columns = [[0,1,2,3,4,5,6],[0,6,1,3,2,5,4],[0,4,6,3,1,5,2],[0,2,4,3,6,5,1],[0,1,2,3,4,5,6]]
        return VStack(spacing:9) {
            HStack {
                VStack(alignment:.leading,spacing:3){heading("December",33);Text("14 – 18   ·   School week").foregroundStyle(.secondary).font(nbFont(16,.medium))}
                Spacer()
                HStack(spacing:0){
                    ForEach(["chevron.left","chevron.right"],id:\.self){icon in symbol(icon,17).frame(width:46,height:44)}
                }.glassEffect(.regular.interactive()).onTapGesture{sheet="December"}
            }
            HStack(alignment:.top,spacing:6){
                VStack(spacing:6) {
                    Color.clear.frame(height:57)
                    ForEach(0..<7){i in Text(hours[i]).font(nbFont(13,.medium)).foregroundStyle(.secondary).frame(height:44)}
                }.frame(width:40)
                ForEach(0..<5) { d in
                    VStack(spacing:6) {
                        VStack(spacing:3){
                            Text(["MON","TUE","WED","THU","FRI"][d]).font(nbFont(11,.semibold))
                            Text("\(14+d)").font(nbFont(22,.semibold))
                        }.frame(maxWidth:.infinity,minHeight:57).foregroundStyle(d==0 ? paper:ink).background(d==0 ? ink:.clear,in:.rect(cornerRadius:18))
                        ForEach(0..<7){row in
                            let i=columns[d][row]
                            Group{if letters[i].count==1 {Text(letters[i]).font(nbFont(19,.bold))}else{symbol(letters[i],16)}}
                                .frame(maxWidth:.infinity,minHeight:44).panel(colors[i],14)
                                .overlay{if row==4 && d==0 {RoundedRectangle(cornerRadius:14).strokeBorder(pine,lineWidth:2.5)}}
                                .onTapGesture{sheet=course[i]}
                        }
                    }
                }
            }
            HStack(spacing:12){
                tileBadge(4,44)
                VStack(alignment:.leading,spacing:3){
                    Text("Spanish II").font(nbFont(23,.bold)).tracking(-0.7)
                    Text("A-131   ·   11:05 – 11:55").font(nbFont(15))
                }
                Spacer()
                VStack(spacing:0){Text("30").font(nbFont(29,.semibold));Text("min left").font(nbFont(12,.medium))}
            }.card(86,blue,24,pad:17)
            line("Due this week","3 tasks")
            workRows(3)
        }.padding(.horizontal,16).padding(.top,10)
    }
    // 5. Tasks get the primary space while the current class stays in view.
    var work:some View {
        VStack(spacing:11) {
            top("My day", subtitle:"Monday, December 14")
            HStack(spacing:10) {
                VStack(alignment:.leading,spacing:7) {
                    HStack{tileTag("Due today");Spacer();symbol("checkmark.circle",18)}
                    Spacer()
                    Text("2 tasks").font(nbFont(33,.bold)).tracking(-1.4)
                    HStack(spacing:4){ForEach(0..<5){i in Capsule().fill(pine.opacity(i<3 ? 1:0.16)).frame(height:6)}}
                    Text("3 of 5 done").font(nbFont(15,.medium))
                }.card(148,lilac)
                VStack(alignment:.leading,spacing:7) {
                    HStack{tileTag("Study time");Spacer();symbol("timer",18)}
                    Spacer()
                    Text("35 min").font(nbFont(33,.bold)).tracking(-1.4).padding(.bottom,13)
                    Text("Free at 12:05").font(nbFont(15,.medium))
                }.card(148,lime)
            }.onTapGesture{tab=1}
            line("Assignments","All work")
            workRows(3)
            HStack(spacing:10) {small(5,82); small(6,82)}
            VStack(spacing:8) {
                HStack(spacing:12) {
                    tileBadge(4,33)
                    VStack(alignment:.leading,spacing:2) {
                        Text("Spanish II").font(nbFont(19,.bold))
                        Text("A-131   ·   Ends 11:55").font(nbFont(14))
                    }
                    Spacer()
                    Text("30 min left").font(nbFont(15,.semibold))
                }
                ProgressLine()
            }.card(94,blue,25,pad:17).onTapGesture{sheet=course[4]}
            tomorrow
        }.padding(.horizontal,16).padding(.top,7)
    }


    // 6. The school's illustrated identity, with the live class crossing the masthead.
    var campus:some View {
        VStack(spacing:0) {
            ZStack(alignment:.bottomTrailing) {
                Image("Campus").resizable().scaledToFit().frame(width:345).offset(x:18,y:0)
                VStack(alignment:.leading,spacing:10) {
                    HStack{
                        HStack(spacing:9){
                            VStack(spacing:2){ForEach([8,16,23,5],id:\.self){i in Capsule().frame(width:CGFloat(i),height:4.5)}}
                            Text("Next Block").font(nbFont(20,.semibold)).tracking(-0.7)
                        }
                        Spacer()
                        tools.environment(\.colorScheme,.dark)
                    }
                    heading("Monday",42)
                    Text("December 14").font(nbFont(18,.medium))
                    Spacer()
                }.padding(.horizontal,21).padding(.top,8).foregroundStyle(.white)
            }.frame(height:209).background(hex(0x19483e)).clipped()
            VStack(spacing:12) {
                HStack(spacing:10){
                    VStack(alignment:.leading,spacing:6){
                        HStack{tileTag("Now  ·  B");Spacer();symbol("clock",17)}
                        Spacer()
                        Text("Spanish II").font(nbFont(28,.bold)).tracking(-1.2)
                        Text("A-131  ·  30m left").font(nbFont(16,.medium))
                        ProgressLine().padding(.top,7)
                    }.card(150,blue,26,pad:18).onTapGesture{sheet=course[4]}
                    VStack(alignment:.leading,spacing:6) {
                        HStack{tileTag("Last bell");Spacer();symbol("bell",17)}
                        Spacer()
                        Text("2:40").font(nbFont(39,.semibold)).tracking(-2)
                        Text("Geometry").font(nbFont(16,.medium))
                    }.card(150,lime,26,pad:18).frame(width:157).onTapGesture{sheet=course[6]}
                }
                line("Today's lunch","12:05 – 1:30")
                HStack(spacing:10) {
                    ForEach(0..<2){i in
                        VStack(alignment:.leading,spacing:6){
                            HStack{symbol(i==0 ? "fork.knife":"takeoutbag.and.cup.and.straw",21);Spacer();symbol("arrow.up.right",13)}
                            Spacer()
                            Text(i==0 ? "North":"South Campus").font(nbFont(14,.medium)).opacity(0.8)
                            Text(i==0 ? "Crispy chicken":"Coconut curry").font(nbFont(19,.bold)).tracking(-0.6)
                        }.card(115,i==0 ? peach:butter,23)
                    }
                }.onTapGesture{tab=3}
                line("Due today","35 min")
                workRows(2)
                tomorrow
            }.padding(.horizontal,16).padding(.top,-25)
        }
    }
    // 7. A segmented day clock, with a marker for the current minute.
    var dial:some View {
        VStack(spacing:10) {
            top("Monday",subtitle:"December 14")
            ZStack {
                Circle().fill(base).padding(24)
                ForEach(0..<7) { i in
                    let a=[0.0,0.055,0.224,0.393,0.477,0.622,0.851,1.0]
                    let mid=(a[i]+a[i+1])*Double.pi-Double.pi/2
                    Circle().trim(from:a[i]+0.005,to:a[i+1]-0.005)
                        .stroke(colors[i],style:StrokeStyle(lineWidth:49,lineCap:.butt))
                        .rotationEffect(.degrees(-90)).padding(26)
                    Group{if letters[i].count==1 { Text(letters[i]).font(nbFont(20,.bold)) }else{symbol(letters[i],18)}}
                        .foregroundStyle(pine).offset(x:139*cos(mid),y:139*sin(mid))
                }
                VStack(spacing:6){
                    tileTag("Now   /   B block")
                    heading("Spanish II",35)
                    Text("A-131   ·   11:05 – 11:55").font(nbFont(15,.medium))
                    Text("30 min left").font(nbFont(17,.semibold)).padding(.horizontal,18).padding(.vertical,9).background(blue,in:.capsule).foregroundStyle(pine).padding(.top,7)
                }
                Circle().fill(pine).frame(width:14,height:14).overlay{Circle().stroke(.white,lineWidth:3)}.offset(x:-26,y:160)
            }.frame(width:330,height:330).onTapGesture{sheet=course[4]}
            HStack {Text("7:45 AM");Spacer();Text("2:40 PM")}.font(nbFont(15,.semibold)).opacity(0.7).padding(.top,-32)
            line("After Spanish","2 blocks")
            HStack(spacing:10){small(5,80);small(6,80)}
            line("Due today","35 min")
            workRows(2)
            briefTomorrow
        }.padding(.horizontal,16).padding(.top,7)
    }
    // 8. Tap any folded card to expand it in place.
    var deck:some View {
        VStack(spacing:10) {
            HStack {
                heading("Mon, Dec 14",32)
                Button{sheet="December"} label:{symbol("chevron.down",13).frame(width:44,height:44)}.buttonStyle(.plain).glassEffect(.regular.interactive(),in:.circle)
                Spacer()
                tools
            }.padding(.horizontal,6)
            VStack(spacing:-24) {
                ForEach(0..<7){ i in
                    let active = i==selected
                    VStack(alignment:.leading,spacing:10) {
                        HStack(spacing:11) {
                            tileBadge(i,29)
                            if active {tileTag(i==4 ? "Now  ·  B block" : "Details")}
                            else {Text(course[i]).font(nbFont(18,.semibold)).tracking(-0.5)}
                            Spacer()
                            Text(hours[i]+" – "+ends[i]).font(nbFont(15,.medium))
                        }
                        if active {
                            HStack {
                                VStack(alignment:.leading,spacing:8) {
                                    heading(course[i],36)
                                    Text(detail[i]).font(nbFont(18,.medium))
                                }
                                Spacer()
                                Flower().frame(width:77)
                            }.transition(.opacity)
                            if i==4 { HStack{ProgressLine();Text("30 min left").font(nbFont(15,.medium))} }
                        }
                    }.card((active ? 180:58)+(i==6 ? 0:24),colors[i],26,pad:15)
                    .onTapGesture{ withAnimation(.smooth(duration:0.32)){selected=i} }
                }
            }.padding(.horizontal,1)
            HStack {
                symbol("checkmark.circle",22)
                Text("2 due today").font(nbFont(18,.semibold))
                Spacer()
                Text("35 min").font(nbFont(16,.medium))
                symbol("chevron.right",14)
            }.padding(.horizontal,19).frame(height:59).panel(lime,23).onTapGesture{tab=1}
            dates.glassEffect(.regular.interactive())
            briefTomorrow
        }.padding(.horizontal,15).padding(.top,12)
    }
}

@main
struct TileStudy:App {
    @State private var variant=Int(ProcessInfo.processInfo.arguments.last ?? "") ?? 1
    @State private var night=false
    var body:some Scene {
        WindowGroup {
            Surface(id:variant).id(variant)
                .environment(\.colorScheme,night ? .dark : .light)
                .preferredColorScheme(night || variant==6 ? .dark:.light)
                .task {
                    let input = URL.documentsDirectory.appendingPathComponent("variant")
                    var last = ""
                    while !Task.isCancelled {
                        if let key = try? String(contentsOf:input,encoding:.utf8),key != last,
                           let i = Int(key.suffix(1)), 1...8 ~= i {
                            last=key
                            variant=i
                            night=key.hasPrefix("d")
                        }
                        do { try await Task.sleep(for:.milliseconds(250)) } catch { return }
                    }
                }
                .onOpenURL { url in
                    guard let host=url.host,let i=Int(host),1...8 ~= i else {return}
                    variant=i
                    night = url.path.hasSuffix("dark")
                }
        }
    }
}
