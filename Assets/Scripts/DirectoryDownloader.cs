using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.Networking;

public class DirectoryDownloader : DownloaderBase
{
    private List<string> filesToDownload;
    private string resourcePathForFilesToDownload;
    private int concurrentDownloadCounter;
    private int numberOfFilesDownloaded;
    private int numberOfFilesToDownload;
    private Dictionary<string, int> downloadAttemptsPerFile = new Dictionary<string, int>();
    private List<Tuple<UnityWebRequest, string>> activeRequestAndFileNameTupleList = new List<Tuple<UnityWebRequest, string>>();
    private Coroutine downloadCoroutine;
    private string pathToSaveFiles;
    private int port;
    
    private const int MAX_CONCURRENT_DOWNLOADS = 2;
    private const int MAX_DOWNLOAD_ATTEMPTS = 3;

    public override void Initialize(DownloadState downloadState, ServerConfiguration serverConfiguration, DownloadPresenter downloadPresenter)
    {
        base.Initialize(downloadState, serverConfiguration, downloadPresenter);

        pathToSaveFiles = serverConfiguration.GetPathToSaveFiles();
        port = int.Parse(serverConfiguration.FileDownloadServerPort);
        filesToDownload = downloadState.FilesToDownload;
        resourcePathForFilesToDownload = downloadState.ResourcePathForFilesToDownload ?? "";
        numberOfFilesToDownload = filesToDownload.Count;
        downloadPresenter.SetFileList(filesToDownload);
        Debug.Log($"[Downloader] Init -> targetPath={pathToSaveFiles}, files={numberOfFilesToDownload}");
        downloadCoroutine = downloadPresenter.StartCoroutine(DownloadFiles());
    }
    
    private IEnumerator DownloadFiles()
    {
        var directoryInfo = new DirectoryInfo(pathToSaveFiles);
        if (directoryInfo.Exists == false)
        {
            directoryInfo.Create();
            Debug.Log($"[Downloader] Created directory {directoryInfo.FullName}");
        }

        while (filesToDownload.Count > 0)
        {
            while (concurrentDownloadCounter < MAX_CONCURRENT_DOWNLOADS && filesToDownload.Count > 0)
            {
                var fileName = filesToDownload[0];
                filesToDownload.RemoveAt(0);
                if (downloadAttemptsPerFile.TryGetValue(fileName, out _) == false)
                {
                    downloadAttemptsPerFile[fileName] = 1;
                }

                DownloadFile(fileName);
            }

            UpdateDownloadProgress();

            yield return null;
        }

        //Wait until final downloads finish
        while (concurrentDownloadCounter > 0)
        {
            UpdateDownloadProgress();
            yield return null;
        }

#if UNITY_WEBGL && !UNITY_EDITOR
        Debug.Log("[Downloader] Syncing IDBFS after downloads...");
        bool syncOk = true;
        yield return WebGLSyncHelper.SyncToIndexedDB("PostDownload", 15f, ok => syncOk = ok);
        Debug.Log($"[Downloader] Sync complete. Success={syncOk}");
        if (!syncOk)
        {
            downloadState.StopAndShowError("IDBFS sync failed; check browser console for MUO_BeginSyncFiles details.");
            yield break;
        }
#endif

        serverConfiguration.AllFilesDownloaded = true;
        ServerConfigurationModel.SaveServerConfigurations();
        
        StateManager.GoToState<GameState>();
    }

    private void UpdateDownloadProgress()
    {
        foreach (var tuple in activeRequestAndFileNameTupleList)
        {
            downloadPresenter.SetDownloadProgress(tuple.Item2, tuple.Item1.downloadProgress);
        }
    }

    private void DownloadFile(string fileName)
    {
        var uri = DownloadState.GetUri(serverConfiguration.FileDownloadServerUrl, port, resourcePathForFilesToDownload + fileName);
        var request = UnityWebRequest.Get(uri);
        var filePath = Path.Combine(pathToSaveFiles, fileName);
        Debug.Log($"[Downloader] Start {fileName} -> {uri} -> {filePath}");
        var fileDownloadHandler = new DownloadHandlerFile(filePath) {removeFileOnAbort = true};
        request.downloadHandler = fileDownloadHandler;
        request.SendWebRequest().completed += operation => SingleFileDownloadFinished(request, fileName);
        activeRequestAndFileNameTupleList.Add(new Tuple<UnityWebRequest, string>(request, fileName));
        ++concurrentDownloadCounter;
    }

    private void RequeueOrFail(string fileName, string reason)
    {
        if (downloadAttemptsPerFile[fileName] >= MAX_DOWNLOAD_ATTEMPTS)
        {
            var error = $"[Downloader] {fileName} failed after {downloadAttemptsPerFile[fileName]} attempts: {reason}";
            downloadPresenter.StopCoroutine(downloadCoroutine);
            downloadCoroutine = null;
            downloadState.StopAndShowError(error);
        }
        else
        {
            var attempt = downloadAttemptsPerFile[fileName] + 1;
            downloadAttemptsPerFile[fileName] = attempt;
            Debug.Log($"[Downloader] Re-downloading {fileName}, attempt:{attempt} because {reason}");
            filesToDownload.Insert(0, fileName);
            downloadPresenter.SetDownloadProgress(fileName, 0f);
        }
    }

    private void SingleFileDownloadFinished(UnityWebRequest request, string fileName)
    {
        //If download coroutine was stopped, do nothing
        if (downloadCoroutine == null)
        {
            return;
        }
        
        --concurrentDownloadCounter;
        activeRequestAndFileNameTupleList.RemoveAll(x => x.Item1 == request);
        if (request.result == UnityWebRequest.Result.Success)
        {
            long size = 0;
            long downloadedBytes = (long)request.downloadedBytes;
            try
            {
                var fi = new FileInfo(Path.Combine(pathToSaveFiles, fileName));
                size = fi.Exists ? fi.Length : 0;
            }
            catch { /* ignore */ }
            // Handle zero-byte files: allow them but warn
            if (size == 0)
            {
                Debug.LogWarning($"[Downloader] Download finished - {fileName} (0 bytes - empty file)");
                ++numberOfFilesDownloaded;
                downloadPresenter.SetFileDownloaded(fileName);
                downloadPresenter.UpdateView(numberOfFilesDownloaded, numberOfFilesToDownload);
            }
            // Handle size mismatch: this is an error
            else if (downloadedBytes > 0 && size != downloadedBytes)
            {
                if (File.Exists(Path.Combine(pathToSaveFiles, fileName)))
                {
                    try { File.Delete(Path.Combine(pathToSaveFiles, fileName)); } catch { /* ignore */ }
                }
                var reason = $"size check failed (file size {size}, downloadedBytes {downloadedBytes})";
                RequeueOrFail(fileName, reason);
            }
            // Success: file size matches downloaded bytes
            else
            {
                Debug.Log($"[Downloader] Download finished - {fileName} ({size} bytes, downloadedBytes={downloadedBytes})");
                ++numberOfFilesDownloaded;
                downloadPresenter.SetFileDownloaded(fileName);
                downloadPresenter.UpdateView(numberOfFilesDownloaded, numberOfFilesToDownload);
            }
        }
        else
        {
            if(downloadAttemptsPerFile[fileName] >= MAX_DOWNLOAD_ATTEMPTS)
            {
                var error = $"Error while downloading {fileName}: {request.error}";
                downloadPresenter.StopCoroutine(downloadCoroutine);
                downloadCoroutine = null;
                downloadState.StopAndShowError(error);
            }
            else
            {
                var attempt = downloadAttemptsPerFile[fileName] + 1;
                downloadAttemptsPerFile[fileName] = attempt;
                Debug.Log($"[Downloader] Re-downloading file, attempt:{attempt}");
                filesToDownload.Insert(0, fileName);
                downloadPresenter.SetDownloadProgress(request.uri.AbsolutePath, 0f);
            }
        }

    }

    public override void Dispose()
    {
        if (downloadCoroutine != null)
        {
            downloadPresenter.StopCoroutine(downloadCoroutine);
            downloadCoroutine = null;
        }
        filesToDownload = null;
        downloadAttemptsPerFile?.Clear();
        downloadAttemptsPerFile = null;
        activeRequestAndFileNameTupleList?.ForEach(tuple =>
        {
            var webRequest = tuple.Item1;
            webRequest?.Abort();
            webRequest?.Dispose();
        });
        activeRequestAndFileNameTupleList?.Clear();
        activeRequestAndFileNameTupleList = null;
        concurrentDownloadCounter = 0;
        numberOfFilesDownloaded = 0;
        numberOfFilesToDownload = 0;
        base.Dispose();
    }
}