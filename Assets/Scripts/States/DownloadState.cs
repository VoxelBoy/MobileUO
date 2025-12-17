using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using UnityEngine;
using UnityEngine.Networking;

public class DownloadState : IState
{
    public List<string> FilesToDownload;
    public string ResourcePathForFilesToDownload;
    
    public static readonly List<string> NeededUoFileExtensions = new() {".def", ".mul", ".idx", ".uop", ".enu", ".rle", ".txt"};
    public const string DefaultFileDownloadPort = "8080";
    
    private readonly DownloadPresenter downloadPresenter;
    
    private ServerConfiguration serverConfiguration;
    private DownloaderBase downloader;
    private const string H_REF_PATTERN = @"<a\shref=[^>]*>([^<]*)<\/a>";

    public DownloadState(DownloadPresenter downloadPresenter)
    {
        this.downloadPresenter = downloadPresenter;
        downloadPresenter.BackButtonPressed += OnBackButtonPressed;
        downloadPresenter.CellularWarningYesButtonPressed += OnCellularWarningYesButtonPressed;
        downloadPresenter.CellularWarningNoButtonPressed += OnCellularWarningNoButtonPressed;
    }

    private void OnCellularWarningYesButtonPressed()
    {
        downloadPresenter.ToggleCellularWarning(false);
        StartDirectoryDownloader();
    }
    
    private void OnCellularWarningNoButtonPressed()
    {
        downloadPresenter.ToggleCellularWarning(false);
        StateManager.GoToState<ServerConfigurationState>();
    }

    private void OnBackButtonPressed()
    {
        StateManager.GoToState<ServerConfigurationState>();
    }

    public void Enter()
    {
        Screen.sleepTimeout = SleepTimeout.NeverSleep;
        serverConfiguration = ServerConfigurationModel.ActiveConfiguration;
        Debug.Log($"Downloading files to {serverConfiguration.GetPathToSaveFiles()}");
        var port = int.Parse(serverConfiguration.FileDownloadServerPort);
        
        if (serverConfiguration.AllFilesDownloaded || Application.isEditor && string.IsNullOrEmpty(serverConfiguration.ClientPathForUnityEditor) == false)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            // Ensure downloadPresenter GameObject is active to run coroutine
            if (!downloadPresenter.gameObject.activeInHierarchy)
            {
                downloadPresenter.gameObject.SetActive(true);
            }
            
            downloadPresenter.StartCoroutine(WebGLSyncHelper.SyncToIndexedDB("EnterAlreadyDownloaded", 15f, ok =>
            {
                Debug.Log($"[DownloadState] Pre-existing files sync complete. Success={ok}");
                StateManager.GoToState<GameState>();
            }));
#else
            StateManager.GoToState<GameState>();
#endif
        }
        else
        {
            downloadPresenter.gameObject.SetActive(true);

            //Figure out what kind of downloader we should use
            if (serverConfiguration.FileDownloadServerUrl.ToLowerInvariant().Contains(".zip"))
            {
                downloader = new ZipDownloader();
                downloader.Initialize(this, serverConfiguration, downloadPresenter);
            }
            else if (serverConfiguration.FileDownloadServerUrl.ToLowerInvariant().Contains("uooutlands.com"))
            {
                downloader = new OutlandsDownloader();
                downloader.Initialize(this, serverConfiguration, downloadPresenter);
            }
            else if (serverConfiguration.FileDownloadServerUrl.ToLowerInvariant().Contains("uorenaissance.com"))
            {
                downloader = new RenaissanceDownloader();
                downloader.Initialize(this, serverConfiguration, downloadPresenter);
            }
            else
            {
                //Get list of files to download from server
                var uri = GetUri(serverConfiguration.FileDownloadServerUrl, port);
                var request = UnityWebRequest.Get(uri);
                //This request should not take more than 5 seconds, the amount of data being received is very small
                request.timeout = 5;
                request.SendWebRequest().completed += operation =>
                {
                    if (request.isHttpError || request.isNetworkError)
                    {
                        var error = $"Error while making initial request to server: {request.error}";
                        StopAndShowError(error);
                        return;
                    }

                    var headers = request.GetResponseHeaders();

                    if (headers.TryGetValue("Content-Type", out var contentType))
                    {
                        if (contentType.Contains("application/json"))
                        {
                            //Parse json response to get list of files
                            Debug.Log($"Json response: {request.downloadHandler.text}");
                            FilesToDownload = Newtonsoft.Json.JsonConvert.DeserializeObject<List<string>>(request.downloadHandler.text);
                        }
                        else if (contentType.Contains("text/html"))
                        {
                            FilesToDownload = new List<string>(Regex
                                .Matches(request.downloadHandler.text, H_REF_PATTERN, RegexOptions.IgnoreCase)
                                .Cast<Match>()
                                .Select(match => match.Groups[1].Value));
                        }
                    }

                    if (FilesToDownload != null)
                    {
                        FilesToDownload.RemoveAll(file => NeededUoFileExtensions.Any(file.Contains) == false);
                        SetFileListAndDownload(FilesToDownload);
                    }
                    else
                    {
                        StopAndShowError("Could not determine file list to download");
                    }
                };
            }
        }
    }

    public void SetFileListAndDownload(List<string> filesList, string resourcePathForFilesToDownload = null)
    {
        FilesToDownload = filesList;
        ResourcePathForFilesToDownload = resourcePathForFilesToDownload;

        Debug.Log($"FilesToDownload: {FilesToDownload.Count}");
        Debug.Log($"ResourcePathForFilesToDownload: {ResourcePathForFilesToDownload}");
        Debug.Log($"FilesToDownload: {string.Join(", ", FilesToDownload)}");

        //Check that some of the essential UO files exist
        var hasAnimationFiles = UtilityMethods.EssentialUoFilesExist(FilesToDownload);
                    
        if (FilesToDownload.Count == 0 || hasAnimationFiles == false)
        {
            var error = "Download directory does not contain UO files such as anim.mul or animationFrame1.uop";
            StopAndShowError(error);
            return;
        }

        if (Application.internetReachability == NetworkReachability.ReachableViaCarrierDataNetwork)
        {
            ShowCellularWarning();
        }
        else
        {
            StartDirectoryDownloader();
        }
    }

    private void StartDirectoryDownloader()
    {
        downloader = new DirectoryDownloader();
        downloader.Initialize(this, serverConfiguration, downloadPresenter);
    }

    private void ShowCellularWarning()
    {
        downloadPresenter.ToggleCellularWarning(true);
    }

    public static Uri GetUri(string serverUrl, int port, string fileName = null)
    {
        // Check if serverUrl is already a full URL (contains scheme)
        if (serverUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || 
            serverUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            // Parse as full URL
            var baseUri = new Uri(serverUrl);
            var fullUrlBuilder = new UriBuilder(baseUri);
            
            // If port is specified separately and different from URL port, use it
            // (This handles cases where user enters URL with wrong port)
            if (port > 0 && port != 80 && port != 443 && fullUrlBuilder.Port != port)
            {
                fullUrlBuilder.Port = port;
            }
            
            // Append fileName to the path if provided
            if (!string.IsNullOrEmpty(fileName))
            {
                // Combine existing path with fileName
                // Remove trailing slash from existing path and leading slash from fileName
                var existingPath = fullUrlBuilder.Path.TrimEnd('/');
                var fileNamePath = fileName.TrimStart('/');
                
                if (string.IsNullOrEmpty(existingPath))
                {
                    fullUrlBuilder.Path = "/" + fileNamePath;
                }
                else
                {
                    // Append fileName to existing path
                    fullUrlBuilder.Path = existingPath + "/" + fileNamePath;
                }
            }
            
            return fullUrlBuilder.Uri;
        }
        
        // Legacy format: hostname only, construct from parts
        var httpPort = port == 80;
        var httpsPort = port == 443;
        var defaultPort = httpPort || httpsPort;
        var scheme = httpsPort ? "https" : "http";
        var serverUrlWithoutHttp = serverUrl.Replace("http://", "");
        serverUrlWithoutHttp = serverUrlWithoutHttp.Replace("https://", "");
        var legacyUriBuilder = new UriBuilder(scheme, serverUrlWithoutHttp, defaultPort ? -1 : port, fileName);
        return legacyUriBuilder.Uri;
    }

    public void StopAndShowError(string error)
    {
        Debug.LogError(error);
        //Stop downloads
        downloadPresenter.ShowError(error);
        downloadPresenter.ClearFileList();
    }

    public void Exit()
    {
        Screen.sleepTimeout = SleepTimeout.SystemSetting;
        
        downloadPresenter.ClearFileList();
        downloadPresenter.gameObject.SetActive(false);
        downloader?.Dispose();
        
        FilesToDownload = null;
        serverConfiguration = null;
    }
}