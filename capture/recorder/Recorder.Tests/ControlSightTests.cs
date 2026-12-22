using System;
using System.Collections.Generic;
using System.Linq;
using Pdt.Recorder;
using Xunit;

namespace Pdt.Recorder.Tests;

/// <summary>One made-up element: no screen is needed to test the rules.</summary>
internal sealed class FakeSeen : ISeen {
    public string Type { get; init; } = "Text";
    public string Name { get; init; } = "";
    public string Help { get; init; } = "";
    public string LabelledBy { get; init; } = "";
    public string PageAddress { get; init; } = "";
    public Box? Rect { get; init; }
    public bool CanInvoke { get; init; }
    public CellPlace? Cell { get; init; }
    public ISeen? Parent { get; set; }
    public ISeen? Previous { get; set; }
    public IEnumerable<string> TextInside { get; init; } = Array.Empty<string>();
}

public class ControlSightTests {
    private static readonly Box Window = new(0, 0, 1200, 900);
    private static FakeSeen Page(string address = "") => new() { Type = "Document", PageAddress = address, Rect = Window };

    [Fact]
    public void WordsOnATileAreTheTile() {
        var tile = new FakeSeen { Type = "Group", CanInvoke = true, Rect = new(30, 100, 170, 80), TextInside = new[] { " ", "Orders", "12 open" }, Parent = Page() };
        var words = new FakeSeen { Name = "12 open", Rect = new(40, 120, 50, 20), Parent = tile };
        var seen = ControlSight.Find(words, Window);
        Assert.Same(tile, seen!.Element);
        Assert.Equal(SeenRole.Commit, seen.Role);
        Assert.Equal(new SeenName("Orders", "inside", ""), ControlSight.NameOf(seen));
    }

    [Fact]
    public void APageThatListensForEveryClickIsNoTile() {
        var body = new FakeSeen { Type = "Group", CanInvoke = true, Rect = new(0, 80, 1200, 800), TextInside = new[] { "Welcome" }, Parent = Page() };
        Assert.Null(ControlSight.Find(new FakeSeen { Name = "Welcome", Rect = new(10, 90, 60, 20), Parent = body }, Window));
    }

    [Fact]
    public void ThePictureInAButtonIsTheButton() {
        var button = new FakeSeen { Type = "Button", Name = "Refresh the list", Parent = Page() };
        var seen = ControlSight.Find(new FakeSeen { Type = "Image", Parent = button }, Window);
        Assert.Same(button, seen!.Element);
        Assert.Equal("", ControlSight.NameOf(seen).From);
    }

    [Theory]
    [InlineData("Edit", SeenRole.Field)]
    [InlineData("ListItem", SeenRole.Choice)]
    [InlineData("Hyperlink", SeenRole.Commit)]
    public void WhatAPressedControlDoes(string type, object role) =>
        Assert.Equal((SeenRole)role, ControlSight.Find(new FakeSeen { Type = type, Parent = Page() }, Window)!.Role);

    [Fact]
    public void ACellSaysItsColumnAndRow() {
        var cell = new FakeSeen { Type = "DataItem", Name = "Open", Cell = new("Status", "SO-48213"), Parent = Page() };
        Assert.Equal(SeenRole.Cell, ControlSight.Find(new FakeSeen { Name = "Open", Parent = cell }, Window)!.Role);
        var link = new FakeSeen { Type = "Hyperlink", Name = "SO-48213", Parent = cell };
        Assert.Equal(new CellPlace("Status", "SO-48213"), ControlSight.CellAround(link));
        Assert.Null(ControlSight.CellAround(new FakeSeen { Type = "Button", Parent = Page() }));
    }

    private static FakeSeen Field(string name, string help, params ISeen[] before) {
        ISeen? last = null;
        foreach (var b in before) { ((FakeSeen)b).Previous = last; last = b; }
        return new FakeSeen { Type = "Edit", Name = name, Help = help, Rect = new(144, 596, 177, 21), Previous = last, Parent = Page() };
    }
    private static FakeSeen InFront(string words) => new() { Name = words, Rect = new(24, 596, 81, 19) };

    [Theory]
    [InlineData("MM-DD-YYYY", "MM-DD-YYYY")]   // the page's own hint
    [InlineData("dd.mm.yyyy", "")]             // a format, whoever says it
    [InlineData("", "")]
    public void AFieldKnownByItsHintTakesTheWordsInFrontOfIt(string name, string help) {
        var got = ControlSight.NameOf(new Seen(Field(name, help, InFront("Delivery date: *")), SeenRole.Field));
        Assert.Equal(new SeenName("Delivery date", "beside", name), got);
    }

    [Fact]
    public void AFieldWithANameOfItsOwnKeepsIt() =>
        Assert.Equal(new SeenName("Quantity", "", ""), ControlSight.NameOf(new Seen(Field("Quantity", "", InFront("Boxes")), SeenRole.Field)));

    [Fact]
    public void AHintWithNothingBesideItStaysTheName() =>
        Assert.Equal(new SeenName("Enter it", "", ""), ControlSight.NameOf(new Seen(Field("Enter it", "Enter it"), SeenRole.Field)));

    [Fact]
    public void ALabelThePageDeclaresComesFirst() {
        var field = new FakeSeen { Type = "ComboBox", LabelledBy = "Priority:", Rect = new(144, 596, 80, 20), Previous = InFront("Other") };
        Assert.Equal(new SeenName("Priority", "label", ""), ControlSight.NameOf(new Seen(field, SeenRole.Field)));
    }

    [Fact]
    public void WordsOnTheOtherSideOfAnotherFieldAreThatFieldsWords() {
        var other = new FakeSeen { Type = "Edit", Rect = new(110, 596, 30, 20) };
        Assert.Equal("", ControlSight.Beside(Field("", "", InFront("Quantity"), other)));
    }

    [Fact]
    public void ASentenceOrTextFarAwayIsNoLabel() {
        Assert.Equal("", ControlSight.Beside(Field("", "", InFront("Type the date the customer asked for on the telephone"))));
        Assert.Equal("", ControlSight.Beside(Field("", "", new FakeSeen { Name = "Orders", Rect = new(24, 200, 81, 19) })));
    }

    [Fact]
    public void ALabelIsFoundBeforeTheGroupAFieldIsIn() {
        var group = new FakeSeen { Type = "Group", Rect = new(140, 590, 200, 30), Previous = InFront("Due date"), Parent = Page() };
        var field = new FakeSeen { Type = "Edit", Rect = new(144, 596, 177, 21), Parent = group };
        Assert.Equal("Due date", ControlSight.Beside(field));
    }

    [Theory]
    [InlineData(24, 596, true)]    // in front
    [InlineData(144, 575, true)]   // over it
    [InlineData(400, 596, false)]  // behind it
    [InlineData(144, 500, false)]  // far over it
    public void WhereALabelStands(int x, int y, bool beside) =>
        Assert.Equal(beside, ControlSight.IsBeside(new(x, y, 81, 19), new(144, 596, 177, 21)));

    [Theory]
    [InlineData("https://desk.example.com/orders/12?q=Contoso&token=abc#row4", "https://desk.example.com/orders/12")]
    [InlineData("https://ana:secret@desk.example.com/a", "https://desk.example.com/a")]
    [InlineData("http://localhost:8080/", "http://localhost:8080/")]
    [InlineData("file:///C:/Users/ana/order.html", "")]
    [InlineData("about:blank", "")]
    [InlineData("", "")]
    public void AnAddressIsKeptWithoutWhatWasAskedOfIt(string address, string kept) {
        var button = new FakeSeen { Type = "Button", Parent = new FakeSeen { Type = "Group", Parent = Page(address) } };
        Assert.Equal(kept, ControlSight.PageOf(button));
    }

    [Theory]
    [InlineData("Status Row 0", "DataGridViewTextBoxCell(DataGridViewCell)", "Status")]
    [InlineData("Status Row 0", "", "")]
    [InlineData("Status", "DataGridViewTextBoxCell(DataGridViewCell)", "")]
    public void AFormsGridNamesTheColumnInTheCell(string name, string help, string column) =>
        Assert.Equal(column, ControlSight.FormsColumn(name, help));

    [Theory]
    [InlineData("Due date", "Due date")]
    [InlineData("2026", "")]
    [InlineData(null, "")]
    public void ASheetsFirstRowIsAHeadingOnlyInWords(string? cell, string heading) => Assert.Equal(heading, ControlSight.HeadingOf(cell));
}

public class PressRulesTests {
    private static readonly DateTime T = new(2026, 12, 22, 9, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData(true, false, 100, "invoked", "Same")]
    [InlineData(true, false, 3000, "invoked", "Same")]
    [InlineData(true, true, 2000, "invoked", "Written")]          // the program answered late: not twice
    [InlineData(true, true, 2000, "toggle_changed", "Same")]      // says more than the click did
    [InlineData(false, false, 400, "selection_changed", "Uses")]
    [InlineData(false, false, 1500, "invoked", "None")]
    [InlineData(true, false, 5000, "invoked", "None")]
    public void OnePressIsOneAct(bool same, bool written, int ms, string kind, string join) =>
        Assert.Equal(join, PressRules.Of(same, written, TimeSpan.FromMilliseconds(ms), kind).ToString());

    [Fact]
    public void ADragIsNoClick() {
        Assert.True(PressRules.IsClick(100, 100, 104, 97));
        Assert.False(PressRules.IsClick(100, 100, 160, 100));
    }

    [Fact]
    public void AChoiceIsForTheCellThatOpenedItsList() {
        var cell = new Opener("Status", "SO-48213", new(200, 300, 63, 33), 7, T);
        var under = new Box(200, 363, 140, 28);
        Assert.Same(cell, PressRules.ChosenFor(cell, 7, "ListItem", "Done", under, T.AddSeconds(2)));
        Assert.Null(PressRules.ChosenFor(cell, 8, "ListItem", "Done", under, T.AddSeconds(2)));                         // another program
        Assert.Null(PressRules.ChosenFor(cell, 7, "ListItem", "Done", under, T.AddSeconds(40)));                        // long after
        Assert.Null(PressRules.ChosenFor(cell, 7, "ListItem", "Done", new Box(700, 363, 140, 28), T.AddSeconds(2)));    // elsewhere
        Assert.Null(PressRules.ChosenFor(cell, 7, "ListItem", "Done", new Box(210, 302, 40, 28), T.AddSeconds(2)));     // in the cell itself
        Assert.Null(PressRules.ChosenFor(null, 7, "ListItem", "Done", under, T));
    }

    [Theory]
    [InlineData("Button", "Save", 200, false)]        // the form's own button
    [InlineData("Hyperlink", "Cancel", 200, false)]
    [InlineData("CheckBox", "Urgent", 200, false)]
    [InlineData("Button", "15", 260, true)]           // a day of its calendar
    [InlineData("MenuItem", "Done", 200, true)]
    [InlineData("Custom", "Done", 200, true)]         // a list the page draws itself
    [InlineData("Custom", "Approve", 290, false)]     // further along the page
    public void OnlyWhatAListIsMadeOfIsAChoiceInOne(string type, string name, int x, bool chosen) {
        var field = new Opener("Status", "", new(200, 300, 100, 33), 7, T);
        var at = new Box(x, 363, 60, 28);
        Assert.Equal(chosen, PressRules.ChosenFor(field, 7, type, name, at, T.AddSeconds(2)) != null);
    }

    [Fact]
    public void ATextBoxOpensNoListOfPlainElements() {
        var text = new Opener("Comment", "", new(200, 300, 300, 33), 7, T, Typed: true);
        var under = new Box(200, 363, 140, 28);
        Assert.Null(PressRules.ChosenFor(text, 7, "Group", "Approve", under, T.AddSeconds(2)));
        Assert.NotNull(PressRules.ChosenFor(text, 7, "ListItem", "Contoso", under, T.AddSeconds(2)));   // what it suggests
    }

    [Fact]
    public void PressesAndReleasesOfTheButton() {
        var e = new ButtonEdges();
        Assert.Equal((false, false), e.Next(false, false));
        Assert.Equal((true, false), e.Next(true, true));
        Assert.Equal((false, false), e.Next(true, false));
        Assert.Equal((false, true), e.Next(false, false));
        Assert.Equal((true, true), e.Next(false, true));     // a tap between two looks
        Assert.Equal((false, false), e.Next(false, false));
    }

    [Fact]
    public void APicturesNameIsTheMomentOfTheClick() {
        var press = new DateTimeOffset(new DateTime(2026, 12, 22, 9, 5, 7, 42, DateTimeKind.Local)).ToUnixTimeMilliseconds();
        Assert.Equal("20261222-090507-042_click.jpg", PressShots.FileName(press));
    }
}
