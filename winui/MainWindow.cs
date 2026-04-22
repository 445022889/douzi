
using Microsoft.UI;
using Microsoft.UI.Text;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Imaging;
using Microsoft.UI.Xaml.Shapes;
using Microsoft.Web.WebView2.Core;
using Windows.Storage;
using Windows.Storage.Pickers;
using WinRT.Interop;
using winui.Models;
using winui.Services;

namespace winui;

public sealed class MainWindow : Window
{
    private const double SidebarWidth = 214;
    private const double TitleBarHeight = 52;
    private const string CreateUrl = "https://www.doubao.com/chat/create-image";
    private const string LoginUrl = "https://www.doubao.com/chat/";
    private static readonly Uri LogoUri = new("ms-appx:///Assets/doubao_avatar.png");

    private readonly AccountRepository _repo = new();
    private readonly DoubaoApiService _api = new();

    private readonly List<AccountItem> _accounts = [];
    private readonly List<BrowserTab> _tabs = [];
    private readonly Dictionary<string, WebTabContext> _tabContexts = [];

    private BrowserTab? _selectedTab;
    private string _keyword = string.Empty;
    private DispatcherTimer? _toastTimer;

    private readonly Grid _titleBarDragRegion = new() { Background = Brush(Colors.Transparent) };
    private readonly StackPanel _sidebarAccountsHost = new() { Spacing = 3 };
    private readonly StackPanel _tabsHost = new() { Orientation = Orientation.Horizontal, Spacing = 8, Margin = new Thickness(12, 8, 140, 0) };
    private readonly TextBox _sidebarSearchBox = new();
    private readonly TextBox _homeSearchBox = new();
    private readonly TextBlock _summaryText = new();
    private readonly StackPanel _homeCardsHost = new() { Spacing = 12 };
    private readonly Grid _homePane = new();
    private readonly Grid _browserPane = new() { Visibility = Visibility.Collapsed, Background = Brush(Colors.White) };
    private readonly ContentControl _browserContentHost = new();
    private readonly Border _toast;

    private readonly BrowserTab _homeTab;

    public MainWindow()
    {
        Title = "豆子";
        ExtendsContentIntoTitleBar = true;
        var presenter = AppWindow?.Presenter as OverlappedPresenter;
        presenter?.SetBorderAndTitleBar(false, false);

        _sidebarSearchBox.PlaceholderText = "账号、豆包号等";
        _sidebarSearchBox.Background = Brush(Colors.Transparent);
        _sidebarSearchBox.BorderThickness = new Thickness(0);
        _sidebarSearchBox.Padding = new Thickness(42, 10, 8, 10);
        _sidebarSearchBox.FontSize = 13;
        _sidebarSearchBox.Foreground = Brush(Argb(255, 123, 132, 156));
        _sidebarSearchBox.TextChanged += (_, _) =>
        {
            _keyword = _sidebarSearchBox.Text?.Trim() ?? string.Empty;
            if (_homeSearchBox.Text != _keyword)
            {
                _homeSearchBox.Text = _keyword;
            }
            RenderAccounts();
        };

        _homeSearchBox.PlaceholderText = "输入账号、豆包号搜索";
        _homeSearchBox.Background = Brush(Argb(255, 244, 246, 251));
        _homeSearchBox.BorderBrush = Brush(Argb(255, 228, 232, 241));
        _homeSearchBox.BorderThickness = new Thickness(1);
        _homeSearchBox.CornerRadius = new CornerRadius(14);
        _homeSearchBox.Padding = new Thickness(42, 10, 14, 10);
        _homeSearchBox.FontSize = 14;
        _homeSearchBox.Foreground = Brush(Argb(255, 96, 107, 133));
        _homeSearchBox.TextChanged += (_, _) =>
        {
            var value = _homeSearchBox.Text?.Trim() ?? string.Empty;
            if (_keyword == value)
            {
                return;
            }
            _keyword = value;
            if (_sidebarSearchBox.Text != value)
            {
                _sidebarSearchBox.Text = value;
            }
            RenderAccounts();
        };

        _summaryText.FontSize = 13;
        _summaryText.Foreground = Brush(Argb(255, 126, 135, 158));

        _browserPane.Children.Add(_browserContentHost);

        _toast = new Border
        {
            Visibility = Visibility.Collapsed,
            Background = Brush(Argb(255, 245, 248, 255)),
            BorderBrush = Brush(Argb(255, 219, 228, 255)),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(14),
            Padding = new Thickness(16, 12, 16, 12),
            Margin = new Thickness(20, 16, 20, 0),
            VerticalAlignment = VerticalAlignment.Top,
            HorizontalAlignment = HorizontalAlignment.Stretch,
            Child = new TextBlock
            {
                FontSize = 14,
                TextWrapping = TextWrapping.Wrap,
                Foreground = Brush(Argb(255, 58, 84, 185)),
            },
        };

        _homeTab = new BrowserTab
        {
            Id = "home",
            Title = "账号管理",
            InitialUrl = string.Empty,
            IsHome = true,
            CanClose = false,
            AccountId = null,
        };
        _tabs.Add(_homeTab);
        _selectedTab = _homeTab;

        Content = BuildRoot();
        SetTitleBar(_titleBarDragRegion);

        BuildHomePane();
        RenderTabs();
        SelectTab(_homeTab.Id);
        LoadAccounts();
    }

    private FrameworkElement BuildRoot()
    {
        var root = new Grid
        {
            Background = Brush(Argb(255, 246, 247, 251)),
        };
        root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(SidebarWidth) });
        root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(TitleBarHeight) });
        root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

        var sidebar = BuildSidebar();
        Grid.SetRowSpan(sidebar, 2);
        root.Children.Add(sidebar);

        var titleBar = BuildTitleBar();
        Grid.SetColumn(titleBar, 1);
        root.Children.Add(titleBar);

        var mainArea = new Grid { Background = Brush(Colors.White) };
        Grid.SetColumn(mainArea, 1);
        Grid.SetRow(mainArea, 1);
        mainArea.Children.Add(_homePane);
        mainArea.Children.Add(_browserPane);
        mainArea.Children.Add(_toast);
        root.Children.Add(mainArea);

        return root;
    }

    private FrameworkElement BuildSidebar()
    {
        var sidebar = new Grid
        {
            Width = SidebarWidth,
            MinWidth = SidebarWidth,
            MaxWidth = SidebarWidth,
            Background = Brush(Argb(255, 238, 237, 245)),
        };
        sidebar.RowDefinitions.Add(new RowDefinition { Height = new GridLength(52) });
        sidebar.RowDefinitions.Add(new RowDefinition { Height = new GridLength(54) });
        sidebar.RowDefinitions.Add(new RowDefinition { Height = new GridLength(58) });
        sidebar.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

        var brand = new Grid { Margin = new Thickness(14, 6, 12, 0) };
        brand.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        brand.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var brandWrap = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            Spacing = 10,
            VerticalAlignment = VerticalAlignment.Center,
        };
        brandWrap.Children.Add(new Image { Source = new BitmapImage(LogoUri), Width = 24, Height = 24 });
        brandWrap.Children.Add(new TextBlock
        {
            Text = "豆子",
            FontSize = 18,
            FontWeight = FontWeights.Bold,
            Foreground = Brush(Argb(255, 27, 34, 49)),
            VerticalAlignment = VerticalAlignment.Center,
        });
        brand.Children.Add(brandWrap);

        var logoButton = PlainButton(new FontIcon
        {
            Glyph = "\uE8B7",
            FontSize = 18,
            Foreground = Brush(Argb(255, 49, 58, 82)),
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
        });
        logoButton.Width = 28;
        logoButton.Height = 28;
        Grid.SetColumn(logoButton, 1);
        brand.Children.Add(logoButton);
        sidebar.Children.Add(brand);

        var navCard = new Border
        {
            Margin = new Thickness(12, 0, 12, 10),
            Background = Brush(Colors.White),
            CornerRadius = new CornerRadius(16),
            Child = BuildHomeNavButton(),
        };
        Grid.SetRow(navCard, 1);
        sidebar.Children.Add(navCard);

        var searchWrap = new Grid { Margin = new Thickness(12, 0, 12, 4) };
        searchWrap.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        searchWrap.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        searchWrap.Children.Add(_sidebarSearchBox);
        searchWrap.Children.Add(new FontIcon
        {
            Glyph = "\uE721",
            FontSize = 18,
            Foreground = Brush(Argb(255, 143, 150, 173)),
            Margin = new Thickness(6, 11, 0, 0),
            HorizontalAlignment = HorizontalAlignment.Left,
            VerticalAlignment = VerticalAlignment.Top,
        });
        var filterButton = PlainButton(new FontIcon
        {
            Glyph = "\uE71C",
            FontSize = 18,
            Foreground = Brush(Argb(255, 143, 150, 173)),
        });
        filterButton.Width = 28;
        filterButton.Height = 28;
        Grid.SetColumn(filterButton, 1);
        searchWrap.Children.Add(filterButton);
        Grid.SetRow(searchWrap, 2);
        sidebar.Children.Add(searchWrap);
