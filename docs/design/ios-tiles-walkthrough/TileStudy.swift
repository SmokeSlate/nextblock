// Next Block iOS walkthrough. Static school fixtures, isolated from the installed app.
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
    var paper:Color { id==2 ? (dark ? hex(0x1b2c25) : hex(0xeaf0e4)) : (dark ? hex(0x14221f) : hex(0xf7f7f1)) }
    var sky:Color {dark ? hex(0x203755):blue}
    var ink:Color { dark ? hex(0xf4f6ed) : pine }
    var base:Color { dark ? hex(0x263732) : .white }

    init(id:Int) {
        self.id=id
        _tab = State(initialValue: id==3 ? 1 : id==4 ? 2 : id==5 ? 3 : 0)
    }
    @State var popup=false
    var body:some View {
        Group {
            if id<=5 || [10,17,19].contains(id) {
                TabView(selection:$tab) {
                    Tab("Today",systemImage:"calendar",value:0) {
                        scroll { if id==2 {deck} else if id==17 {weekend} else {mosaic} }
                    }
                    Tab("Work",systemImage:"checklist",value:1) { scroll { work } }
                    Tab("Classes",systemImage:"book.closed.fill",value:2) { scroll { classes } }
                    Tab("Lunch",systemImage:"fork.knife",value:3) { scroll { lunch } }
                }.tabBarMinimizeBehavior(.onScrollDown)
                    .task { if id==10 || id==19 {popup=true} }
                    .sheet(isPresented:$popup) {
                        Group {if id==10 {account} else {periodDetail}}
                            .padding(20).foregroundStyle(ink)
                            .presentationDetents([.height(id==10 ? 505 : 435)])
                            .presentationDragIndicator(.visible)
                    }
            } else {
                scroll {
                    VStack(alignment:.leading,spacing:16) {
                        switch id {
                        case 6: spanish
                        case 7,9: editTask
                        case 8: canvasTask
                        case 11: searchPage
                        case 12: settings
                        case 13: appearance
                        case 14: editor
                        case 15: connections
                        case 16: widgets
                        case 18: welcome
                        default: setup
                        }
                    }.padding(.horizontal,17).padding(.top,9)
                }
            }
        }.tint(dark ? lime:pine)
    }
    func scroll<Content:View>(@ViewBuilder _ content:()->Content)->some View {
        ScrollView {content().padding(.bottom,12)}.scrollIndicators(.hidden)
            .background(paper.ignoresSafeArea()).foregroundStyle(ink)
    }
    func bar(_ title:String,_ action:String="ellipsis",back:String="chevron.left")->some View {
        HStack {
            glassButton(back){}
            Spacer()
            Text(title).font(nbFont(18,.semibold)).tracking(-0.4)
            Spacer()
            if action=="checkmark" {
                Button{} label:{symbol(action,20).frame(width:44,height:44)}
                    .buttonStyle(.plain).foregroundStyle(paper).glassEffect(.regular.tint(ink).interactive(),in:.circle)
            } else if action=="" {Color.clear.frame(width:44,height:44)}
            else {glassButton(action){}}
        }.frame(height:46)
    }
    func sectionTitle(_ title:String,_ detail:String="")->some View {
        HStack {
            Text(title).font(nbFont(21,.bold)).tracking(-0.6)
            Spacer()
            if !detail.isEmpty {Text(detail).font(nbFont(15,.medium)).foregroundStyle(.secondary)}
        }.padding(.horizontal,3)
    }
    func groupBox<Content:View>(@ViewBuilder _ content:()->Content)->some View {
        VStack(spacing:0){content()}.padding(.horizontal,15).padding(.vertical,3)
            .background(base,in:.rect(cornerRadius:24))
    }
    func row(_ icon:String,_ title:String,_ color:Color,_ value:String="",_ more:Bool=true)->some View {
        HStack(spacing:12){
            symbol(icon,16).frame(width:34,height:34).panel(color,11)
            Text(title).font(nbFont(17,.medium)).tracking(-0.35)
            Spacer(minLength:3)
            if value=="on" || value=="off" {Toggle("",isOn:.constant(value=="on")).labelsHidden()}
            else {
                if value != "" {Text(value).font(nbFont(15)).foregroundStyle(.secondary)}
                if more { symbol("chevron.right",12).foregroundStyle(.secondary) }
            }
        }.frame(height:56).lineLimit(1).minimumScaleFactor(0.8)
    }
    var rule:some View {Divider().padding(.leading,46)}
    func callToAction(_ title:String,_ sf:String)->some View {
        HStack(spacing:9){symbol(sf,17);Text(title).font(nbFont(17,.semibold))}
            .foregroundStyle(paper).frame(maxWidth:.infinity,minHeight:54)
            .glassEffect(.regular.tint(ink).interactive(),in:.capsule)
    }
    func sectionPicker(_ names:[String],_ active:Int=0)->some View {
        Picker("",selection:.constant(active)) {
            ForEach(names.indices,id:\.self){i in Text(names[i]).tag(i)}
        }.pickerStyle(.segmented).labelsHidden()
    }
    func taskRow(_ i:Int, _ due:String,_ estimate:String, done:Bool=false)->some View {
        HStack(spacing:12) {
            symbol(done ? "checkmark.circle.fill":i==1 ? "book.closed":"circle",21)
                .foregroundStyle(ink.opacity(done ? 0.5:0.82)).frame(width:25)
            VStack(alignment:.leading,spacing:5){
                Text((tasks+["Read chapter 4","Lab notes","Outline essay"])[i]).font(nbFont(17,.semibold)).tracking(-0.35).strikethrough(done)
                HStack(spacing:6){
                    Circle().fill([blue,aqua,lilac,butter,aqua,butter][i]).frame(width:9,height:9)
                    Text((subjects+["English IX","Hon Biology","English IX"])[i])
                    if !estimate.isEmpty {Text("·  "+estimate)}
                }.font(nbFont(14,.medium)).foregroundStyle(.secondary)
            }
            Spacer(minLength:0)
            Text(due).font(nbFont(15,.medium)).foregroundStyle(ink.opacity(0.78))
            symbol("chevron.right",11).opacity(0.4)
        }.frame(height:id==3 ? 67:72).opacity(done ? 0.68:1)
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
                }.frame(maxWidth:.infinity,minHeight:54).foregroundStyle(i==(id==17 ? 0:1) ? paper : ink)
                    .background(i==(id==17 ? 0:1) ? ink : Color.clear,in:.rect(cornerRadius:15))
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
            ForEach(id==17 ? [0,1,2,3,4,5,6] : [0,6,1,3,2,5,4],id:\.self){i in
                Group{ if letters[i].count==1 {Text(letters[i]).font(nbFont(14,.bold))} else {symbol(letters[i],13)} }
                .frame(width:28,height:31).panel(colors[i],9)
            }
            symbol("chevron.right",11).opacity(0.6)
        }.padding(.horizontal,14).frame(height:55).background(base,in:.rect(cornerRadius:20))
    }
    var tomorrow:some View {
        VStack(spacing:11){
            HStack{Text(id==17 ? "Next school day":"Tomorrow").bold();Text(id==17 ? "Mon, Dec 14":"Tue, Dec 15").opacity(0.65);Spacer();Text("7:45 – 2:40");symbol("chevron.right",11)}.font(nbFont(15))
            HStack(spacing:5){
                ForEach(id==17 ? [0,1,2,3,4,5,6] : [0,6,1,3,2,5,4],id:\.self){i in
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
            dates.glassEffect(.regular.interactive(),in:.rect(cornerRadius:18))
            briefTomorrow
        }.padding(.horizontal,15).padding(.top,12)
    }
    var work:some View {
        VStack(spacing:11) {
            top("Work", subtitle:"Monday, December 14")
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

                    Text("15 min + 20 min").font(nbFont(15,.medium))
                }.card(148,lime)
            }
            sectionPicker(["Open","Today","Done","All"]).padding(.vertical,3)
            sectionTitle("Today","2 due")
            groupBox{taskRow(0,"2:30 PM","15 min");Divider();taskRow(1,"4:00 PM","20 min")}
            sectionTitle("Tomorrow","Dec 15").padding(.top,5)
            groupBox{taskRow(2,"9:00 AM","25 min");Divider();taskRow(3,"3:00 PM","10 min")}
            sectionTitle("Later","Dec 16").padding(.top,5)
            groupBox{taskRow(4,"11:59 PM","30 min")}
        }.padding(.horizontal,16).padding(.top,7)
    }
    let subjectsAll=["English IX","Spanish II","Computer Science","Geometry","History","Music","Hon Biology"]
    let rooms=["B-50","A-131","B-107","B-L208","A-52","B-30","B-S010"]
    let palette=[butter,blue,lime,lilac,rose,peach,aqua]
    let marks=["text.book.closed","globe.americas","terminal","triangle","building.columns","music.note","leaf"]
    func classTile(_ i:Int)->some View {
        VStack(alignment:.leading,spacing:6) {
            HStack {
                Text(String("ABCDEFG".map(String.init)[i])).font(nbFont(17,.bold)).frame(width:32,height:32)
                    .background(.white.opacity(0.6),in:.rect(cornerRadius:10))
                Spacer()
                symbol(marks[i],22)
            }
            Spacer(minLength:2)
            Text(subjectsAll[i]).font(nbFont(21,.bold)).tracking(-0.65).lineLimit(1).minimumScaleFactor(0.78)
            Text(rooms[i]).font(nbFont(15,.medium)).opacity(0.8)
        }.card(126,palette[i],23,pad:15)
    }
    var classes:some View {
        VStack(alignment:.leading,spacing:11) {
            top("Classes",subtitle:"7 classes  ·  1 unlinked block")
            ForEach(0..<3){i in HStack(spacing:11){classTile(i*2);classTile(i*2+1)}}
            HStack(spacing:11){
                classTile(6)
                VStack(alignment:.leading,spacing:7){
                    HStack{symbol("link.badge.plus",22);Spacer();symbol("chevron.right",12)}
                    Spacer()
                    Text("Advisory").font(nbFont(21,.bold)).tracking(-0.6)
                    Text("Link a class").font(nbFont(15,.medium)).foregroundStyle(.secondary)
                }.padding(15).frame(maxWidth:.infinity,minHeight:126,maxHeight:126)
                 .background(base,in:.rect(cornerRadius:23)).overlay{RoundedRectangle(cornerRadius:23).strokeBorder(ink.opacity(0.25),style:StrokeStyle(lineWidth:1.5,dash:[6,5]))}
            }
            sectionTitle("Coming up","Today").padding(.top,6)
            lesson(6,height:62)
        }.padding(.horizontal,16).padding(.top,7)
    }
    func menu(_ first:Bool)->some View {
        let dishes=first ? ["Crispy chicken","Roasted potatoes, green beans","Tomato soup, garden salad","Apple crumble"]:["Coconut chicken curry","Jasmine rice, roasted squash","Lentil soup, cucumber salad","Fresh pineapple"]
        return VStack(alignment:.leading,spacing:12){
            HStack {
                Text(first ? "North Campus":"South Campus").font(nbFont(16,.semibold))
                Spacer()
                symbol(first ? "fork.knife":"takeoutbag.and.cup.and.straw",19)
            }
            heading(dishes[0],29)
            Divider().overlay(pine.opacity(0.12))
            ForEach(1...3,id:\.self){i in
                HStack(spacing:10){
                    symbol(["","carrot","leaf","birthday.cake"][i],15).frame(width:21)
                    Text(dishes[i]).font(nbFont(16,.medium)).tracking(-0.2)
                }
            }
        }.card(224,first ? peach:lime,26,pad:19)
    }
    var lunch:some View {
        VStack(spacing:12){
            top("Lunch",subtitle:"Monday, December 14",profile:true)
            dates
            HStack(spacing:10){
                symbol("clock",17)
                Text("12:05 – 1:30").font(nbFont(17,.semibold))
                Spacer()
                Text("Starts in 40 min").font(nbFont(15,.medium))
            }.padding(.horizontal,17).frame(height:54).panel(blue,19)
            menu(true)
            menu(false)
            HStack {symbol("arrow.right",15);Text("Next up");Spacer();Text("Geometry   ·   1:40").bold()}.font(nbFont(16)).padding(.horizontal,17).frame(height:52).panel(lilac,18)
        }.padding(.horizontal,16).padding(.top,7)
    }
    @ViewBuilder var spanish:some View {
        bar("Class","pencil")
        hero(171)
        sectionTitle("Work","1 open")
        groupBox{taskRow(0,"2:30 PM","15 min");Divider();row("plus","Add task",blue,"",false)}
        sectionTitle("Next meetings")
        groupBox {
            row("calendar","Tue, Dec 15",blue,"1:40 – 2:40",false);rule
            row("calendar","Wed, Dec 16",blue,"8:10 – 9:10",false);rule
            row("calendar","Thu, Dec 17",blue,"9:20 – 10:20",false)
        }
        sectionTitle("Class details")
        groupBox {row("mappin.and.ellipse","Room",peach,"A-131");rule;row("arrow.up.right","Open in Canvas",rose)}
    }
    var editTask:some View {
        let editing=id==7
        return VStack(alignment:.leading,spacing:15) {
            bar(editing ? "Edit task":"New task","checkmark",back:"xmark")
            VStack(alignment:.leading,spacing:14) {
                HStack {symbol("circle",21);tileTag("Personal task");Spacer();symbol("pencil",17)}
                heading(editing ? "Practice vocabulary":"Finish lab notes",30)
                Text(editing ? "Review chapter 6 verbs and make flashcards for the tricky ones.":"Add observations from the microscope lab.").font(nbFont(17)).lineSpacing(3).fixedSize(horizontal:false,vertical:true)
            }.card(176,editing ? blue:aqua,26,pad:19)
            groupBox {
                row("book.closed","Class",editing ? blue:aqua,editing ? "Spanish II":"Hon Biology")
                rule;row("calendar","Due date",peach,editing ? "Today, Dec 14":"Wed, Dec 16")
                rule;row("clock","Due time",lilac,editing ? "2:30 PM":"11:59 PM")
            }
            sectionTitle("Time estimate",editing ? "15 minutes":"30 minutes")
            HStack(spacing:6) {
                ForEach([10,15,20,30,45],id:\.self){m in
                    let chosen=m==(editing ? 15:30)
                    Text("\(m)m").font(nbFont(16,.semibold)).frame(maxWidth:.infinity,minHeight:48)
                        .foregroundStyle(chosen ? paper:ink).background(chosen ? ink:base,in:.rect(cornerRadius:15))
                }
                symbol("ellipsis",16).frame(width:45,height:48).background(base,in:.rect(cornerRadius:15))
            }
            groupBox {row("checkmark","Completed",lime,"off")}
            callToAction(editing ? "Save changes":"Add task",editing ? "checkmark":"plus").padding(.top,6)
            if editing {
                Label("Delete task",systemImage:"trash").font(nbFont(16,.semibold)).foregroundStyle(.red).frame(maxWidth:.infinity,minHeight:42)
            }
        }
    }
    @ViewBuilder var canvasTask:some View {
        bar("Assignment","arrow.up.right")
        VStack(alignment:.leading,spacing:12) {
            HStack{tileBadge(1,32);Text("Hon Biology").font(nbFont(17,.semibold));Spacer();tileTag("Canvas")}
            heading("Unit 5 review")
            Label("Today at 4:00 PM",systemImage:"clock").font(nbFont(17,.medium))
        }.card(164,aqua,26,pad:20)
        sectionTitle("Instructions")
        VStack(alignment:.leading,spacing:12){
            Text("Review the diagrams on pages 92–96. Label each part of a cell and explain its function in your own words.").lineSpacing(3)
            Divider()
            Label("Cell diagrams.pdf",systemImage:"doc.richtext").fontWeight(.semibold)
        }.padding(19).background(base,in:.rect(cornerRadius:22))
        sectionTitle("Your plan")
        groupBox {row("timer","Time estimate",lilac,"20 minutes");rule;row("checkmark","Mark as done",lime,"off")}
        Text("Marking it done here only updates Next Block. Submit your work in Canvas.").font(nbFont(15)).foregroundStyle(.secondary).padding(.horizontal,4)
        callToAction("Open in Canvas","arrow.up.right")
    }
    var account:some View {
        VStack(alignment:.leading,spacing:14){
            HStack(spacing:14){
                Text("J").font(nbFont(26,.bold)).frame(width:54,height:54).panel(lime,21)
                VStack(alignment:.leading,spacing:3){heading("Jack",27);Text("North Campus").foregroundStyle(.secondary)}
                Spacer()
                glassButton("xmark"){popup=false}
            }
            HStack(spacing:10){
                quick("Search","magnifyingglass",blue)
                quick("Settings","gearshape",lilac)
                quick("Sync","arrow.triangle.2.circlepath",lime)
            }
            groupBox{row("link","Connections",aqua,"2 linked");rule;row("paintpalette","Appearance",peach,"Pine");rule;row("square.grid.2x2","Home & Lock Screen",blue)}
            HStack{Label("Sign out",systemImage:"rectangle.portrait.and.arrow.right").foregroundStyle(.red);Spacer();Text("Synced 2 min ago").font(.footnote).foregroundStyle(.secondary)}.padding(.horizontal,7).padding(.top,7)
        }
    }
    func quick(_ title:String,_ icon:String,_ tint:Color)->some View {
        VStack(spacing:9){symbol(icon,21);Text(title).font(nbFont(15,.semibold))}.frame(maxWidth:.infinity,minHeight:84).panel(tint,22)
    }
    var periodDetail:some View {
        VStack(alignment:.leading,spacing:14) {
            HStack{heading("Spanish II",32); Spacer();glassButton("xmark"){popup=false}}
            HStack{tileBadge(4);Text("A-131   ·   11:05 – 11:55").fontWeight(.medium);Spacer();Text("30m left").fontWeight(.bold)}.padding(15).panel(blue,20)
            sectionTitle("Due today")
            groupBox{taskRow(0,"2:30 PM","15 min")}
            HStack(spacing:12){quick("Open class","book.closed",blue);quick("Add task","plus",lime);quick("Edit block","pencil",peach)}
        }
    }


    @ViewBuilder var searchPage:some View {
        HStack{heading("Search");Spacer();glassButton("xmark"){}}
        HStack{symbol("magnifyingglass",17);Text("Spanish");Spacer();symbol("xmark.circle.fill",16).opacity(0.5)}
            .padding(.horizontal,17).frame(height:51).glassEffect(.regular.interactive())
        sectionPicker(["All","Classes","Work","Blocks"])
        sectionTitle("Classes","1 result")
        HStack {
            tileBadge(4,40)
            VStack(alignment:.leading,spacing:4){ Text("Spanish II").font(nbFont(20,.bold));Text("B block   ·   A-131") }
            Spacer(); symbol("chevron.right",13)
        }.padding(17).panel(blue)
        sectionTitle("Work","1 result")
        groupBox{taskRow(0,"2:30 PM","15 min")}
        sectionTitle("Schedule","3 meetings")
        groupBox {
            row("clock","Today",blue,"11:05 – 11:55");rule
            row("calendar","Tue, Dec 15",blue,"1:40 – 2:40");rule
            row("calendar","Wed, Dec 16",blue,"8:10 – 9:10")
        }
    }
    @ViewBuilder var settings:some View {
        bar("Settings","")
        HStack(spacing:14) {
            Text("J").font(nbFont(25,.bold)).frame(width:53,height:53).panel(lime,18)
            VStack(alignment:.leading,spacing:4){heading("Jack",25);Text("North Campus").font(.callout).foregroundStyle(.secondary)}
            Spacer();symbol("chevron.right",14)
        }.padding(16).background(base,in:.rect(cornerRadius:25))
        sectionTitle("Personalize")
        groupBox {
            row("paintpalette","Appearance",blue,"Pine");rule
            row("rectangle.grid.2x2","Day layout",lilac,"Mosaic");rule
            row("square.grid.2x2","Widgets & Live Activities",lime)
        }
        sectionTitle("Schedule")
        groupBox{
            row("door.left.hand.open","Show rooms",butter,"on");rule
            row("clock.arrow.circlepath","Earlier periods",aqua,"on");rule
            row("calendar.badge.clock","Next school day",blue,"on");rule
            row("fork.knife","Lunch menus",peach,"on")
        }
        sectionTitle("Account")
        groupBox{row("link","Connections",aqua,"2 linked");rule;row("arrow.triangle.2.circlepath","Refresh data",lime,"2 min ago",false)}
    }
    func swatch(_ name:String,_ color:Color,selected:Bool=false)->some View {
        VStack(spacing:7){
            RoundedRectangle(cornerRadius:16).fill(color).frame(height:56)
                .overlay{if selected {symbol("checkmark",19).foregroundStyle(.white)}}
            Text(name).font(nbFont(14,selected ? .bold:.medium))
        }.frame(maxWidth:.infinity)
    }
    func mini(_ isDeck:Bool)->some View {
        VStack(spacing:11){
            VStack(spacing:4){
                if isDeck {
                    ForEach([butter,rose,blue,peach],id:\.self){c in
                        HStack{Circle().frame(width:7,height:7);Capsule().frame(width:45,height:4);Spacer();Capsule().frame(width:16,height:4)}
                            .foregroundStyle(pine.opacity(0.52)).padding(.horizontal,10).frame(height:c==blue ? 41:18).background(c,in:.rect(cornerRadius:8))
                    }
                } else {
                    HStack{VStack(alignment:.leading){Capsule().frame(width:53,height:7);Capsule().frame(width:35,height:4)};Spacer();Flower().frame(width:34)}
                        .padding(.horizontal,11).frame(height:51).panel(blue,12)
                    ForEach(0..<2){j in HStack(spacing:5){ForEach(0..<2){i in RoundedRectangle(cornerRadius:7).fill([butter,aqua,lime,peach][i+j*2]).frame(height:24)}}}
                }
            }.frame(height:108)
            HStack {Text(isDeck ? "Card stack":"Mosaic").font(nbFont(16,.semibold));Spacer();symbol(isDeck ? "circle":"checkmark.circle.fill",19)}
        }.padding(13).background(base,in:.rect(cornerRadius:21)).overlay{if !isDeck {RoundedRectangle(cornerRadius:21).strokeBorder(ink,lineWidth:2)}}
    }
    @ViewBuilder var appearance:some View {
        bar("Appearance","")
        sectionTitle("Day layout")
        HStack(spacing:10) {mini(false);mini(true)}
        sectionTitle("Color mode")
        sectionPicker(["System","Light","Dark"])
        sectionTitle("Themes","See all")
        HStack(spacing:11){
            swatch("Pine",pine,selected:true)
            swatch("Indigo",hex(0x5159a5))
            swatch("Clay",hex(0xa04f35))
            swatch("Graphite",hex(0x404048))
        }
        groupBox {row("paintbrush","Create a theme",lilac);rule;row("bookmark","Saved themes",aqua,"2")}
        groupBox {row("sun.max","Keep colors vivid",butter,"on");rule;row("arrow.down.right.and.arrow.up.left","Compact tiles",blue,"off");rule;row("figure.walk.motion","Reduce motion",peach,"off")}
        Text("Vivid colors also apply in dark mode and Graphite.").font(.footnote).foregroundStyle(.secondary)
    }
    @ViewBuilder var editor:some View {
        bar("Custom theme","checkmark",back:"xmark")
        VStack(alignment:.leading,spacing:9){
            tileTag("Preview").opacity(0.75)
            HStack{
                VStack(alignment:.leading,spacing:5){tileTag("B block");heading("Spanish II",29);Text("A-131  ·  30 min left").font(nbFont(15,.medium))}
                Spacer();Flower().frame(width:85)
            }.card(128,hex(0xafdcd9),23,pad:19)
            HStack(spacing:9){
                Text("Lunch").fontWeight(.semibold).expand().padding(17).panel(hex(0xffd3a7))
                Text("2 due today").fontWeight(.semibold).expand().padding(17).panel(hex(0xe3d5ff))
            }
        }
        groupBox{row("textformat","Theme name",blue,"Sea glass",false)}
        sectionTitle("Palette")
        sectionPicker(["Interface","Blocks","Day tiles"],2)
        groupBox{
            colorEntry("Current class","AFDCD9",hex(0xafdcd9));rule
            colorEntry("Lunch","FFD3A7",hex(0xffd3a7));rule
            colorEntry("Due today","E3D5FF",hex(0xe3d5ff));rule
            colorEntry("Last bell","D3F597",lime)
        }
        callToAction("Save theme","bookmark")
    }
    func colorEntry(_ name:String,_ code:String,_ c:Color)->some View {
        HStack(spacing:13){
            RoundedRectangle(cornerRadius:11).fill(c).frame(width:34,height:34)
            Text(name).fontWeight(.medium);Spacer();Text("#"+code).font(.system(size:14,design:.monospaced)).opacity(0.65)
            symbol("chevron.right",12).opacity(0.5)
        }.frame(height:56)
    }
    func linked(_ title:String,_ sub:String,_ icon:String,_ color:Color)->some View {
        VStack(alignment:.leading,spacing:12) {
            HStack{
                symbol(icon,22).frame(width:44,height:44).background(.white.opacity(0.56),in:.rect(cornerRadius:14))
                Text(title).font(nbFont(23,.bold)).tracking(-0.6);Spacer();Label("Linked",systemImage:"checkmark.circle.fill").font(nbFont(14,.semibold))
            }
            Text(sub).font(nbFont(16,.medium))
            Divider()
            HStack{Text("Manage connection").fontWeight(.semibold);Spacer();symbol("arrow.up.right",15)}
        }.card(156,color,25,pad:18)
    }
    @ViewBuilder var connections:some View {
        bar("Connections","arrow.triangle.2.circlepath")
        HStack{
            symbol("checkmark.circle.fill",18);Text("Up to date").bold();Spacer();Text("Synced 2 min ago").font(.callout)
        }.padding(17).panel(lime,18)
        linked("Google Classroom","4 classes   ·   Google sign-in","graduationcap",blue)
        linked("Canvas","3 classes   ·   Personal token","book.closed",peach)
        sectionTitle("Other sign-in methods")
        groupBox{row("key","Canvas sign-in",rose);rule;row("curlybraces","Google Apps Script",aqua)}
        Text("Manage school access in Next Block. Your existing token or Apps Script connection stays active until you change it.").font(nbFont(15)).lineSpacing(2).foregroundStyle(.secondary)
        callToAction("Open Next Block","arrow.up.right")
    }
    @ViewBuilder var widgets:some View {
        bar("Home & Lock Screen","")
        sectionTitle("Schedule widget")
        HStack{
            VStack(alignment:.leading,spacing:6){
                HStack{tileBadge(4);tileTag("Now")};Spacer();heading("Spanish II",28);Text("A-131   ·   30 min left").font(nbFont(15,.medium))
            }
            Spacer();Divider().overlay(pine.opacity(0.2))
            VStack(alignment:.leading,spacing:7){tileTag("Up next");Text("Lunch").font(nbFont(18,.bold));Text("12:05 – 1:30");Text("Geometry  1:40").font(nbFont(15,.medium))}.padding(.leading,9)
        }.card(150,blue,27,pad:20)
        Text("Touch and hold the Home Screen, then choose Edit → Add Widget → Next Block.").font(nbFont(15)).foregroundStyle(.secondary).padding(.horizontal,5)
        sectionTitle("Live Activity")
        VStack(alignment:.leading,spacing:12) {
            HStack{tileBadge(4,35);VStack(alignment:.leading){Text("Spanish II").font(nbFont(21,.bold));Text("A-131   ·   Ends 11:55").font(.footnote)};Spacer();Text("30:00").font(nbFont(28,.medium)).monospacedDigit()}
            ProgressLine()
            HStack{Text("Next").opacity(0.7);Text("Lunch").bold();Spacer();Text("12:05")}.font(.callout)
        }.card(145,lime,28,pad:19)
        groupBox{row("waveform","Live Activities",lilac,"on");rule;row("iphone","Show on Lock Screen",peach)}
        Text("Open Next Block during school or within an hour of your first class. After school, preview your next school day.").font(nbFont(15)).foregroundStyle(.secondary)
        groupBox{row("arrow.triangle.2.circlepath","Refresh widgets",blue,"2 min ago",false)}
    }
    var weekend:some View {
        VStack(spacing:13){
            top("Sun, Dec 13",subtitle:"")
            dates
            HStack{
                VStack(alignment:.leading,spacing:6){tileTag("Weekend");heading("No classes",34);Text("School starts Monday at 7:45.").font(nbFont(15,.medium))}
                Spacer();symbol("sun.max",52)
            }.card(148,butter,26,pad:22)
            HStack(spacing:10){quick("2 due Monday","checklist",lilac);quick("35 min of work","timer",lime)}
            sectionTitle("Due tomorrow")
            groupBox{taskRow(0,"2:30 PM","15 min");Divider();taskRow(1,"4:00 PM","20 min")}
            HStack{symbol("fork.knife",17);Text("Monday’s lunch").fontWeight(.semibold);Spacer();Text("Both menus");symbol("chevron.right",13)}.padding(17).panel(peach)
            tomorrow
        }.padding(.horizontal,16).padding(.top,7)
    }
    var welcome:some View {
        VStack(alignment:.leading,spacing:21){
            VStack(alignment:.leading,spacing:15){
                HStack(spacing:11) {
                    VStack(spacing:2){ForEach([9,18,25,5],id:\.self){i in Capsule().frame(width:CGFloat(i),height:5)}}
                    Text("Next Block").font(nbFont(25,.semibold)).tracking(-0.9)
                }.padding(.leading,22).padding(.top,25)
                Image("Campus").resizable().scaledToFit()
            }.foregroundStyle(.white).background(pine,in:.rect(cornerRadius:32)).clipShape(.rect(cornerRadius:32))
            heading("Your school day",39)
            Text("See what’s next, plan your work, and check lunch at both schools.").font(nbFont(19)).foregroundStyle(.secondary).lineSpacing(3)
            HStack(spacing:10){quick("Schedule","calendar",blue);quick("Work","checklist",lilac);quick("Lunch","fork.knife",peach)}
            callToAction("Sign in with Next Block","arrow.right").padding(.top,12)
            groupBox {row("key","Use a personal token",aqua)}
            Label("Your sign-in is saved in Keychain.",systemImage:"lock.shield").font(.callout).foregroundStyle(.secondary).frame(maxWidth:.infinity)
        }.padding(.top,19)
    }
    @ViewBuilder var setup:some View {
        bar("Set up Next Block","")
        heading("Choose your day",36)
        Text("Both layouts show your whole schedule. You can switch in Appearance anytime.").font(.body).foregroundStyle(.secondary)
        HStack(spacing:10){mini(false);mini(true)}
        sectionTitle("School accounts")
        groupBox {row("graduationcap","Google Classroom",blue,"4 classes");rule;row("book.closed","Canvas",peach,"3 classes")}
        sectionTitle("On your iPhone")
        groupBox{row("waveform","Live Activities",lime,"on");rule;row("calendar","Next school day",lilac,"on")}
        callToAction("Open my schedule","arrow.right").padding(.top,8)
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
                .preferredColorScheme(night ? .dark:.light)
                .task {
                    let input = URL.documentsDirectory.appendingPathComponent("variant")
                    var last = ""
                    while !Task.isCancelled {
                        if let key = try? String(contentsOf:input,encoding:.utf8),key != last,
                           let i = Int(key.dropFirst()), 1...20 ~= i {
                            last=key
                            variant=i
                            night=key.hasPrefix("d")
                        }
                        do { try await Task.sleep(for:.milliseconds(250)) } catch { return }
                    }
                }
                .onOpenURL { url in
                    guard let host=url.host,let i=Int(host),1...20 ~= i else {return}
                    variant=i
                    night = url.path.hasSuffix("dark")
                }
        }
    }
}
